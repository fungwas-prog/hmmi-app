/**
 * Security rules, tested against the Firestore emulator.
 * Run with: npm run test:rules   (starts the emulator for you)
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  Timestamp,
  setLogLevel,
  where,
} from 'firebase/firestore';
import type { Role } from '../../shared/roles';
import { addDays, churchDate, serviceId } from '../../shared/attendance';

let env: RulesTestEnvironment;
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);

interface As {
  roles?: Role[];
  personId?: string;
  familyId?: string | null;
  /** How many seconds ago the person signed in. */
  signedInAgo?: number;
}

function db(uid: string, as: As = {}) {
  const authTime = now() - (as.signedInAgo ?? 60);
  return env
    .authenticatedContext(uid, {
      roles: as.roles ?? [],
      personId: as.personId ?? '',
      familyId: as.familyId ?? null,
      auth_time: authTime,
      iat: authTime,
    })
    .firestore();
}

const anon = () => env.unauthenticatedContext().firestore();
const usher = () => db('u-usher', { roles: ['member', 'usher'], personId: 'p-usher' });
const member = () => db('u-ann', { roles: ['member'], personId: 'p-ann', familyId: 'f-ann' });
const care = () => db('u-care', { roles: ['member', 'care'], personId: 'p-care' });
const elder = () => db('u-elder', { roles: ['member', 'elder'], personId: 'p-elder' });
const treasurer = (signedInAgo = 60) => db('u-tr1', { roles: ['member', 'treasurer'], personId: 'p-tr1', signedInAgo });
const treasurer2 = (signedInAgo = 60) =>
  db('u-tr2', { roles: ['member', 'treasurer'], personId: 'p-tr2', signedInAgo });
const admin = () => db('u-admin', { roles: ['member', 'admin'], personId: 'p-admin' });
const unlinked = () => db('u-new', {});

const meta = () => ({ opId: crypto.randomUUID(), device: 'test-phone', tapAt: Timestamp.now() });
// Where a request for money goes by the default rules (K 500, 2 Elders; shared/approvals.ts).
const routeOf = (amount: number, byTreasurer = false, category = 'Other') => ({
  category,
  route: amount <= 500 ? 'direct' : byTreasurer ? 'treasurer' : 'elders',
  need: amount <= 500 ? 0 : byTreasurer ? 1 : 2,
  approverIds: [],
  approverNames: [],
});

function person(uid: string, extra: Record<string, unknown> = {}) {
  return {
    name: 'Grace Banda',
    kind: 'visitor',
    familyId: null,
    phone: '+265999000111',
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  };
}

/** Today's date in Lusaka, so attendance falls inside the usher window. */
const TODAY = churchDate(Date.now());
const SVC = serviceId(TODAY, 'sabbath-service');

function attendance(uid: string, svc: string, personId: string, extra: Record<string, unknown> = {}) {
  return {
    serviceId: svc,
    serviceDate: svc.slice(0, 10),
    meeting: 'Sabbath Service',
    personId,
    state: 'present',
    by: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  };
}

function contribution(uid: string, receiptNo: string, extra: Record<string, unknown> = {}) {
  const receipt = receiptNo.startsWith('R');
  return {
    kind: receipt ? 'receipt' : 'collection',
    date: `${receiptNo.slice(1, 5)}-03-07`,
    fund: receipt ? 'Tithes' : 'General Offering',
    amount: 500,
    currency: 'ZMW',
    method: 'Cash',
    ...(receipt
      ? { personId: 'p-ann', asFamily: false }
      : { service: 'Sabbath Service', countedBy: 'Ann', verifiedBy: 'Bo' }),
    status: 'pending',
    createdBy: uid,
    createdAt: serverTimestamp(),
    ...meta(),
    ...extra,
  };
}

/** Writes test data with rules switched off. */
async function seed(path: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

beforeAll(async () => {
  setLogLevel('error');
  env = await initializeTestEnvironment({
    projectId: 'demo-hmmi-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed('people/p-ann', { name: 'Ann Phiri', kind: 'member', familyId: 'f-ann', phone: '+265888' });
  await seed('people/p-ann-son', { name: 'Tom Phiri', kind: 'member', familyId: 'f-ann', phone: null });
  await seed('people/p-other', { name: 'Joe Mwale', kind: 'member', familyId: 'f-other', phone: '+265777' });
  await seed('people/p-ann/private/profile', { email: 'ann@example.com', address: 'Area 47' });
});

describe('sign-in and sessions', () => {
  it('denies everything to signed-out visitors', async () => {
    await assertFails(getDoc(doc(anon(), 'people/p-ann')));
    await assertFails(getDoc(doc(anon(), 'services/2026-12-12')));
    await assertFails(getDoc(doc(anon(), 'config/app')));
  });

  it('gives a signed-in account that is not linked to a person no church data', async () => {
    await assertFails(getDoc(doc(unlinked(), 'people/p-ann')));
    await assertFails(getDoc(doc(unlinked(), 'services/2026-12-12')));
    await assertSucceeds(getDoc(doc(unlinked(), 'users/u-new')));
  });

  it('ignores a role that comes without a linked person', async () => {
    const orphan = db('u-x', { roles: ['admin'] });
    await assertFails(getDoc(doc(orphan, 'config/app')));
  });

  it('ends a member session after 30 days', async () => {
    const day29 = db('u-ann', { roles: ['member'], personId: 'p-ann', signedInAgo: 29 * DAY });
    const day31 = db('u-ann', { roles: ['member'], personId: 'p-ann', signedInAgo: 31 * DAY });
    await assertSucceeds(getDoc(doc(day29, 'people/p-ann')));
    await assertFails(getDoc(doc(day31, 'people/p-ann')));
  });

  it('ends Treasurer and Admin sessions after 7 days', async () => {
    await assertSucceeds(getDoc(doc(treasurer(6 * DAY), 'contributions/R-1')));
    await assertFails(getDoc(doc(treasurer(8 * DAY), 'contributions/R-1')));
    const oldAdmin = db('u-admin', { roles: ['admin'], personId: 'p-admin', signedInAgo: 8 * DAY });
    await assertFails(getDoc(doc(oldAdmin, 'config/app')));
  });

  it('lets Elders see account records and waiting access, but not ushers', async () => {
    await seed('users/u-ann', { roles: ['member'], personId: 'p-ann' });
    await seed('pendingAccess/new@example.com', { personId: 'p-other', roles: ['member'] });
    await assertSucceeds(getDoc(doc(elder(), 'users/u-ann')));
    await assertSucceeds(getDoc(doc(elder(), 'pendingAccess/new@example.com')));
    await assertFails(getDoc(doc(usher(), 'users/u-ann')));
    await assertFails(getDoc(doc(usher(), 'pendingAccess/new@example.com')));
  });

  it('never lets the app write accounts or person links', async () => {
    await assertFails(setDoc(doc(admin(), 'users/u-ann'), { roles: ['admin'] }));
    await assertFails(setDoc(doc(admin(), 'personLinks/p-ann'), { uid: 'u-admin' }));
    await assertFails(getDoc(doc(member(), 'users/u-other')));
  });
});

describe('people', () => {
  it('lets a member read only their own record and family', async () => {
    await assertSucceeds(getDoc(doc(member(), 'people/p-ann')));
    await assertSucceeds(getDoc(doc(member(), 'people/p-ann-son')));
    await assertFails(getDoc(doc(member(), 'people/p-other')));
  });

  it('lets an usher read the roll and add a visitor offline-style with a phone-made id', async () => {
    await assertSucceeds(getDoc(doc(usher(), 'people/p-other')));
    await assertSucceeds(setDoc(doc(usher(), 'people/v-8f2c'), person('u-usher')));
  });

  it('rejects a visitor whose audit fields name someone else', async () => {
    await assertFails(setDoc(doc(usher(), 'people/v-1'), person('u-usher', { createdBy: 'u-elder' })));
    await assertFails(setDoc(doc(usher(), 'people/v-2'), person('u-usher', { updatedBy: 'u-elder' })));
  });

  it('rejects a client-chosen timestamp in place of the server time', async () => {
    await assertFails(setDoc(doc(usher(), 'people/v-3'), person('u-usher', { createdAt: Timestamp.now() })));
  });

  it('rejects unknown fields on the roll, so private data cannot leak into it', async () => {
    await assertFails(setDoc(doc(usher(), 'people/v-4'), person('u-usher', { address: 'Area 47' })));
  });

  it('rejects a write without operation metadata', async () => {
    const { opId: _drop, ...noOp } = person('u-usher');
    await assertFails(setDoc(doc(usher(), 'people/v-5'), noOp));
  });

  it('does not let a member create people', async () => {
    await assertFails(setDoc(doc(member(), 'people/v-6'), person('u-ann')));
  });

  it('lets a member change their own phone number and nothing else', async () => {
    const edit = { updatedBy: 'u-ann', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(updateDoc(doc(member(), 'people/p-ann'), { phone: '+265111', ...edit }));
    await assertFails(updateDoc(doc(member(), 'people/p-ann'), { name: 'Queen Ann', ...edit }));
    await assertFails(updateDoc(doc(member(), 'people/p-ann-son'), { phone: '+265222', ...edit }));
  });

  it('lets an usher edit roll fields but not the creation stamp', async () => {
    const edit = { updatedBy: 'u-usher', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(updateDoc(doc(usher(), 'people/p-other'), { name: 'Joseph Mwale', ...edit }));
    await assertFails(updateDoc(doc(usher(), 'people/p-other'), { createdBy: 'u-usher', ...edit }));
  });

  it('only lets an Admin delete a person', async () => {
    await assertFails(deleteDoc(doc(elder(), 'people/p-other')));
    await assertSucceeds(deleteDoc(doc(admin(), 'people/p-other')));
  });

  it('shows personal details to ushers, Elders and the person, never to the Treasury', async () => {
    await assertSucceeds(getDoc(doc(usher(), 'people/p-ann/private/profile')));
    await assertFails(getDoc(doc(treasurer(), 'people/p-ann/private/profile')));
    await assertFails(getDoc(doc(care(), 'people/p-ann/private/profile')));
    await assertSucceeds(getDoc(doc(member(), 'people/p-ann/private/profile')));
    await assertSucceeds(getDoc(doc(elder(), 'people/p-ann/private/profile')));
  });

  it('lets a member edit their email and address but not their birth date', async () => {
    const stamp = { updatedBy: 'u-ann', updatedAt: serverTimestamp() };
    await assertSucceeds(updateDoc(doc(member(), 'people/p-ann/private/profile'), { address: 'Area 10', ...stamp }));
    await assertFails(updateDoc(doc(member(), 'people/p-ann/private/profile'), { birthDate: '1990-01-01', ...stamp }));
  });

  it('lets ushers manage personal details', async () => {
    const profile = {
      email: 'chipo@example.com',
      comingFrom: 'Kabwe',
      homeChurch: 'Kabwe Central',
      staying: 'staying',
      baptized: 'no',
      wantsBaptism: true,
      birthDate: '2008-03-14',
      updatedBy: 'u-usher',
      updatedAt: serverTimestamp(),
      ...meta(),
    };
    await assertSucceeds(setDoc(doc(usher(), 'people/v-new/private/profile'), profile));
    await assertSucceeds(getDoc(doc(usher(), 'people/v-new/private/profile')));
    await assertSucceeds(setDoc(doc(usher(), 'people/v-new/private/profile'), { ...profile, comingFrom: 'Ndola' }));
    await assertFails(setDoc(doc(usher(), 'people/v-new/private/profile'), { ...profile, updatedBy: 'u-elder' }));
    await assertFails(setDoc(doc(usher(), 'people/v-two/private/profile'), { ...profile, staying: 'forever' }));
    await assertSucceeds(getDoc(doc(elder(), 'people/v-new/private/profile')));
  });

  it('gives the Treasury the roll (name, family, phone) and nothing more about people', async () => {
    await assertSucceeds(getDoc(doc(treasurer(), 'people/p-other')));
    await assertFails(
      updateDoc(doc(treasurer(), 'people/p-other'), {
        name: 'X',
        updatedBy: 'u-tr1',
        updatedAt: serverTimestamp(),
        ...meta(),
      }),
    );
    await seed('people/p-other/photo/portrait', { dataUrl: 'data:image/jpeg;base64,AAAA' });
    await assertFails(getDoc(doc(treasurer(), 'people/p-other/photo/portrait')));
    await seed('attendance/x_p-other', { personId: 'p-other', state: 'present' });
    await assertFails(getDoc(doc(treasurer(), 'attendance/x_p-other')));
  });

  it('lets ushers map families, set family roles and status', async () => {
    const fam = {
      name: 'Mwale family',
      createdBy: 'u-usher',
      createdAt: serverTimestamp(),
      updatedBy: 'u-usher',
      updatedAt: serverTimestamp(),
      ...meta(),
    };
    await assertSucceeds(setDoc(doc(usher(), 'families/f-mwale'), fam));
    await assertSucceeds(getDoc(doc(treasurer(), 'families/f-mwale')));
    await assertFails(setDoc(doc(treasurer(), 'families/f-x'), { ...fam, createdBy: 'u-tr1', updatedBy: 'u-tr1' }));
    const edit = { updatedBy: 'u-usher', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(
      updateDoc(doc(usher(), 'people/p-other'), { familyId: 'f-mwale', familyRole: 'head', status: 'active', ...edit }),
    );
    // A grown-up child at home, and an in-law (a son's or daughter's husband or wife).
    await assertSucceeds(updateDoc(doc(usher(), 'people/p-other'), { familyRole: 'adult_child', ...edit }));
    await assertSucceeds(updateDoc(doc(usher(), 'people/p-other'), { familyRole: 'in_law', ...edit }));
    await assertFails(updateDoc(doc(usher(), 'people/p-other'), { familyRole: 'king', ...edit }));
    await assertFails(updateDoc(doc(usher(), 'people/p-other'), { status: 'gone', ...edit }));
    await assertFails(deleteDoc(doc(usher(), 'families/f-mwale')));
  });

  it('lets ushers (who keep the register) and Elders mark a duplicate as merged, once', async () => {
    const edit = (uid: string) => ({ updatedBy: uid, updatedAt: serverTimestamp(), ...meta() });
    await assertFails(updateDoc(doc(member(), 'people/p-other'), { mergedInto: 'p-ann', ...edit('u-ann') }));
    await assertFails(updateDoc(doc(usher(), 'people/p-other'), { mergedInto: 'p-other', ...edit('u-usher') }));
    await assertSucceeds(updateDoc(doc(usher(), 'people/p-other'), { mergedInto: 'p-ann', ...edit('u-usher') }));
    await assertFails(updateDoc(doc(elder(), 'people/p-other'), { mergedInto: 'p-ann-son', ...edit('u-elder') }));
    await assertFails(
      setDoc(doc(member(), 'mergeDismissed/a__b'), { a: 'a', b: 'b', by: 'u-ann', at: serverTimestamp(), ...meta() }),
    );
    await assertSucceeds(
      setDoc(doc(usher(), 'mergeDismissed/a__b'), { a: 'a', b: 'b', by: 'u-usher', at: serverTimestamp(), ...meta() }),
    );
    await assertSucceeds(getDoc(doc(usher(), 'mergeDismissed/a__b')));
  });

  it('lets ushers edit records copied from Version 55', async () => {
    const t = Timestamp.now();
    await seed('people/MEM0099', {
      name: 'Grace Phiri',
      kind: 'member',
      status: 'active',
      familyId: 'FAM01',
      familyRole: 'dependant',
      phone: null,
      gender: 'Female',
      createdBy: 'migration',
      createdAt: t,
      updatedBy: 'migration',
      updatedAt: t,
      opId: 'v55:MEM0099',
      device: 'v55-migration',
      tapAt: t,
    });
    await seed('people/MEM0099/private/profile', {
      email: null,
      address: null,
      birthDate: '1990-04-01',
      joined: '2019-02-03',
      middleName: null,
      occupation: null,
      updatedBy: 'migration',
      updatedAt: t,
      opId: 'v55:MEM0099:profile',
      device: 'v55-migration',
      tapAt: t,
    });
    const edit = { updatedBy: 'u-usher', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(updateDoc(doc(usher(), 'people/MEM0099'), { phone: '0977000222', ...edit }));
    await assertSucceeds(updateDoc(doc(usher(), 'people/MEM0099/private/profile'), { address: 'Area 6', ...edit }));
    // How the church addresses her, beside her name.
    await assertSucceeds(updateDoc(doc(usher(), 'people/MEM0099'), { knownAs: 'Bana Ruth', ...edit }));
    await assertFails(updateDoc(doc(usher(), 'people/MEM0099'), { knownAs: 'x'.repeat(81), ...edit }));
    // Work and qualifications (optional), kept with the private details.
    await assertSucceeds(
      updateDoc(doc(usher(), 'people/MEM0099/private/profile'), {
        employer: 'Kansanshi Mine',
        qualifications: 'Diploma in Nursing',
        ...edit,
      }),
    );
    await assertFails(
      updateDoc(doc(usher(), 'people/MEM0099/private/profile'), { qualifications: 'x'.repeat(301), ...edit }),
    );
    await assertFails(getDoc(doc(treasurer(), 'people/MEM0099/private/profile')));
  });

  it('accepts a small JPEG portrait from an usher and refuses anything else', async () => {
    const photo = (dataUrl: string) => ({ dataUrl, updatedBy: 'u-usher', updatedAt: serverTimestamp(), ...meta() });
    const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(40_000);
    await assertSucceeds(setDoc(doc(usher(), 'people/v-new/photo/portrait'), photo(jpeg)));
    await assertSucceeds(getDoc(doc(usher(), 'people/v-new/photo/portrait')));
    await assertFails(
      setDoc(doc(usher(), 'people/v-new/photo/portrait'), photo('data:image/jpeg;base64,' + 'A'.repeat(210_000))),
    );
    await assertFails(setDoc(doc(usher(), 'people/v-new/photo/portrait'), photo('data:text/html;base64,PHNjcmlwdD4=')));
    await assertFails(setDoc(doc(member(), 'people/v-new/photo/portrait'), photo(jpeg)));
  });

  it('keeps history append-only and visible to Elders', async () => {
    const entry = { field: 'phone', from: '+265888', to: '+265111', by: 'u-usher', at: serverTimestamp(), ...meta() };
    await assertSucceeds(setDoc(doc(usher(), 'people/p-ann/history/h1'), entry));
    await assertFails(setDoc(doc(usher(), 'people/p-ann/history/h1'), { ...entry, to: 'changed' }));
    await assertFails(getDoc(doc(usher(), 'people/p-ann/history/h1')));
    await assertSucceeds(getDoc(doc(elder(), 'people/p-ann/history/h1')));
  });
});

describe('attendance', () => {
  const id = (svc: string, p: string) => `attendance/${svc}_${p}`;
  const at = (ms: number) => Timestamp.fromMillis(ms);

  it('lets two ushers tick the same person into one record', async () => {
    const usher2 = db('u-usher2', { roles: ['usher'], personId: 'p-usher2' });
    const t = Date.now();
    await assertSucceeds(setDoc(doc(usher(), id(SVC, 'p-ann')), attendance('u-usher', SVC, 'p-ann', { tapAt: at(t) })));
    await assertSucceeds(
      setDoc(doc(usher2, id(SVC, 'p-ann')), attendance('u-usher2', SVC, 'p-ann', { tapAt: at(t + 1000) })),
    );
  });

  it('lets deacons check people in, as in Version 55', async () => {
    const deacon = db('u-deacon', { roles: ['member', 'deacon'], personId: 'p-deacon' });
    await assertSucceeds(setDoc(doc(deacon, id(SVC, 'p-ann')), attendance('u-deacon', SVC, 'p-ann')));
  });

  it('keeps the latest tap: an older tap arriving later is refused', async () => {
    const t = Date.now();
    await assertSucceeds(
      setDoc(doc(usher(), id(SVC, 'p-ann')), attendance('u-usher', SVC, 'p-ann', { state: 'absent', tapAt: at(t) })),
    );
    await assertFails(
      setDoc(doc(usher(), id(SVC, 'p-ann')), attendance('u-usher', SVC, 'p-ann', { tapAt: at(t - 60_000) })),
    );
  });

  it('lets an Elder correct a record whatever its tap time', async () => {
    const t = Date.now();
    await assertSucceeds(setDoc(doc(usher(), id(SVC, 'p-ann')), attendance('u-usher', SVC, 'p-ann', { tapAt: at(t) })));
    await assertSucceeds(
      setDoc(
        doc(elder(), id(SVC, 'p-ann')),
        attendance('u-elder', SVC, 'p-ann', { state: 'absent', tapAt: at(t - 1) }),
      ),
    );
  });

  it('rejects a record whose id does not match its service and person', async () => {
    await assertFails(setDoc(doc(usher(), id(SVC, 'p-other')), attendance('u-usher', SVC, 'p-ann')));
    const other = serviceId(TODAY, 'midweek-service');
    await assertFails(setDoc(doc(usher(), id(other, 'p-ann')), attendance('u-usher', SVC, 'p-ann')));
  });

  it('needs a known reason when away, and no reason otherwise', async () => {
    const ref = doc(usher(), id(SVC, 'p-ann'));
    await assertSucceeds(
      setDoc(ref, attendance('u-usher', SVC, 'p-ann', { state: 'away', reason: 'Sick', note: 'In hospital' })),
    );
    await assertFails(setDoc(ref, attendance('u-usher', SVC, 'p-ann', { state: 'away', reason: 'Bored' })));
    await assertFails(setDoc(ref, attendance('u-usher', SVC, 'p-ann', { state: 'away' })));
    await assertFails(setDoc(ref, attendance('u-usher', SVC, 'p-ann', { state: 'present', reason: 'Sick' })));
    await assertFails(setDoc(ref, attendance('u-usher', SVC, 'p-ann', { state: 'late' })));
  });

  it('refuses ushers outside the window, so late changes go to an Elder', async () => {
    const old = serviceId(addDays(TODAY, -3), 'sabbath-service');
    const future = serviceId(addDays(TODAY, 3), 'sabbath-service');
    await assertFails(setDoc(doc(usher(), id(old, 'p-ann')), attendance('u-usher', old, 'p-ann')));
    await assertFails(setDoc(doc(usher(), id(future, 'p-ann')), attendance('u-usher', future, 'p-ann')));
    await assertSucceeds(setDoc(doc(elder(), id(old, 'p-ann')), attendance('u-elder', old, 'p-ann')));
  });

  it('lets ushers file a refused change on the Conflicts list, which only Elders read', async () => {
    const conflict = {
      path: id(SVC, 'p-ann'),
      data: { state: 'present' },
      label: 'Check in Ann Phiri',
      by: 'u-usher',
      device: 'test-phone',
      tapAt: Timestamp.now(),
      createdAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(doc(usher(), 'conflicts/op1'), conflict));
    await assertFails(getDoc(doc(usher(), 'conflicts/op1')));
    await assertSucceeds(getDoc(doc(elder(), 'conflicts/op1')));
    await assertFails(setDoc(doc(usher(), 'conflicts/op2'), { ...conflict, by: 'u-elder' }));
  });

  it("rejects a check-in recorded in someone else's name", async () => {
    await assertFails(setDoc(doc(usher(), id(SVC, 'p-ann')), attendance('u-elder', SVC, 'p-ann')));
  });

  it('lets a member read their own attendance but not write it', async () => {
    await seed(id(SVC, 'p-ann'), { serviceId: SVC, personId: 'p-ann', state: 'present' });
    await seed(id(SVC, 'p-other'), { serviceId: SVC, personId: 'p-other', state: 'present' });
    await assertSucceeds(getDoc(doc(member(), id(SVC, 'p-ann'))));
    await assertFails(getDoc(doc(member(), id(SVC, 'p-other'))));
    await assertFails(setDoc(doc(member(), id(SVC, 'p-ann')), attendance('u-ann', SVC, 'p-ann')));
  });

  it('never deletes attendance', async () => {
    await seed(id(SVC, 'p-ann'), { serviceId: SVC, personId: 'p-ann', state: 'present' });
    await assertFails(deleteDoc(doc(admin(), id(SVC, 'p-ann'))));
  });
});

describe('care', () => {
  const note = (uid: string, assignees: string[]) => ({
    personId: 'p-ann',
    assignees,
    body: 'Visited; family is well.',
    by: uid,
    createdAt: serverTimestamp(),
    ...meta(),
  });

  it('lets the care team add notes but never edit them', async () => {
    await assertSucceeds(setDoc(doc(care(), 'careNotes/n1'), note('u-care', ['u-care'])));
    await assertFails(setDoc(doc(care(), 'careNotes/n1'), note('u-care', ['u-care'])));
  });

  it('shows a care note only to its assignees and Elders', async () => {
    await seed('careNotes/n2', { personId: 'p-ann', assignees: ['u-care'], body: 'x', by: 'u-care' });
    await seed('careNotes/n3', { personId: 'p-ann', assignees: ['u-other'], body: 'x', by: 'u-other' });
    await assertSucceeds(getDoc(doc(care(), 'careNotes/n2')));
    await assertFails(getDoc(doc(care(), 'careNotes/n3')));
    await assertSucceeds(getDoc(doc(elder(), 'careNotes/n3')));
    await assertFails(getDoc(doc(usher(), 'careNotes/n2')));
    await assertFails(getDoc(doc(treasurer(), 'careNotes/n2')));
  });

  const request = (uid: string, personId: string, extra: Record<string, unknown> = {}) => ({
    personId,
    kind: 'prayer',
    body: 'Please pray for my exams',
    private: false,
    by: uid,
    createdAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });

  it('lets a member send a request only as themselves', async () => {
    await assertSucceeds(setDoc(doc(member(), 'careRequests/r1'), request('u-ann', 'p-ann')));
    await assertFails(setDoc(doc(member(), 'careRequests/r2'), request('u-ann', 'p-other')));
    await assertFails(setDoc(doc(member(), 'careRequests/r3'), request('u-ann', 'p-ann', { kind: 'gossip' })));
    await assertSucceeds(getDoc(doc(care(), 'careRequests/r1')));
    await assertFails(getDoc(doc(treasurer(), 'careRequests/r1')));
  });

  it('lets an usher pass on a request for someone at the door, without reading it back', async () => {
    await assertSucceeds(setDoc(doc(usher(), 'careRequests/r4'), request('u-usher', 'v-new', { kind: 'visit' })));
    await assertSucceeds(getDoc(doc(usher(), 'careRequests/r4')));
    await seed('careRequests/r5', { ...request('u-other', 'v-new'), createdAt: Timestamp.now() });
    await assertFails(getDoc(doc(usher(), 'careRequests/r5')));
  });

  it('shows confidential requests to Elders only', async () => {
    await seed('careRequests/r6', { ...request('u-usher', 'v-new', { private: true }), createdAt: Timestamp.now() });
    await assertFails(getDoc(doc(care(), 'careRequests/r6')));
    await assertSucceeds(getDoc(doc(elder(), 'careRequests/r6')));
  });

  it('lets the visitation team see the roll and attendance to plan visits, not private details or money', async () => {
    await assertSucceeds(getDoc(doc(care(), 'people/p-other')));
    await assertSucceeds(getDoc(doc(care(), 'families/f-mwale')));
    await seed('attendance/2026-12-12~sabbath-service_p-other', { personId: 'p-other', state: 'present' });
    await assertSucceeds(getDoc(doc(care(), 'attendance/2026-12-12~sabbath-service_p-other')));
    await assertFails(getDoc(doc(care(), 'people/p-ann/private/profile')));
    await assertFails(getDoc(doc(care(), 'contributions/R2026-AAAAA')));
  });

  it('keeps planned visits for the team; a visit is done with an outcome or cancelled, never deleted', async () => {
    const visit = {
      personId: 'p-ann',
      name: 'Ann Banda',
      how: 'home',
      date: '2026-12-14',
      time: '15:00',
      who: 'Cara and Bo',
      reason: 'Asked for a visit',
      status: 'planned',
      createdBy: 'u-care',
      createdAt: serverTimestamp(),
      ...meta(),
    };
    await assertSucceeds(setDoc(doc(care(), 'careVisits/v1'), visit));
    await assertFails(setDoc(doc(usher(), 'careVisits/v2'), { ...visit, createdBy: 'u-usher' }));
    await assertFails(setDoc(doc(care(), 'careVisits/v3'), { ...visit, how: 'telepathy' }));
    await assertFails(getDoc(doc(member(), 'careVisits/v1')));
    // What it needs: money to the Treasury, things to the Deacons, linked on the visit.
    await assertSucceeds(
      setDoc(doc(care(), 'careVisits/v4'), {
        ...visit,
        budget: [
          { kind: 'transport', note: null, amount: 150 },
          { kind: 'funeral', note: null, amount: 500 },
        ],
        expenseId: 'REQ-2026-CARE1',
        needs: 'Mealie meal and chairs',
        helpId: 'h1',
      }),
    );
    await assertFails(
      setDoc(doc(care(), 'careVisits/v5'), {
        ...visit,
        budget: Array.from({ length: 11 }, () => ({ kind: 'other', note: 'x', amount: 1 })),
      }),
    );
    await assertSucceeds(
      setDoc(doc(care(), 'careRequests/h1'), {
        personId: 'p-ann',
        name: 'Ann Banda',
        kind: 'help',
        body: 'For the care visit: mealie meal and chairs',
        private: false,
        by: 'u-care',
        createdAt: serverTimestamp(),
        ...meta(),
      }),
    );
    await assertSucceeds(
      setDoc(doc(care(), 'expenseRequests/REQ-2026-CARE1'), {
        purpose: 'Care visit to Ann Banda: Transport K 150.00; Funeral contribution K 500.00',
        amount: 650,
        neededBy: '2026-12-14',
        department: 'Care',
        fund: null,
        requesterName: 'Cara',
        date: '2026-12-12',
        ...routeOf(650),
        status: 'submitted',
        requestedBy: 'u-care',
        createdAt: serverTimestamp(),
        ...meta(),
      }),
    );
    const done = (extra: Record<string, unknown>) => ({ updatedAt: serverTimestamp(), ...meta(), ...extra });
    await assertFails(updateDoc(doc(care(), 'careVisits/v1'), done({ status: 'done' })));
    await assertSucceeds(
      updateDoc(
        doc(care(), 'careVisits/v1'),
        done({ status: 'done', outcome: 'visited', doneDate: '2026-12-14', feedback: 'Well' }),
      ),
    );
    await assertFails(deleteDoc(doc(elder(), 'careVisits/v1')));
  });

  it('sends help to the Deacons; the team takes a request, marks it done, or reopens it', async () => {
    const deacon = db('u-deacon', { roles: ['member', 'deacon'], personId: 'p-deacon' });
    await seed('careRequests/h1', { ...request('u-ann', 'p-ann', { kind: 'help' }), createdAt: Timestamp.now() });
    await seed('careRequests/p1', { ...request('u-ann', 'p-ann', { kind: 'prayer' }), createdAt: Timestamp.now() });
    await assertSucceeds(getDoc(doc(deacon, 'careRequests/h1')));
    await assertFails(getDoc(doc(deacon, 'careRequests/p1')));
    const step = (extra: Record<string, unknown>) => ({ updatedAt: serverTimestamp(), ...meta(), ...extra });
    await assertFails(updateDoc(doc(deacon, 'careRequests/p1'), step({ status: 'inprogress', takenBy: 'u-deacon' })));
    await assertFails(updateDoc(doc(deacon, 'careRequests/h1'), step({ status: 'inprogress', takenBy: 'u-care' })));
    await assertSucceeds(
      updateDoc(doc(deacon, 'careRequests/h1'), step({ status: 'inprogress', takenBy: 'u-deacon', takenName: 'Dan' })),
    );
    await assertFails(updateDoc(doc(deacon, 'careRequests/h1'), step({ status: 'done', body: 'changed' })));
    await assertSucceeds(updateDoc(doc(deacon, 'careRequests/h1'), step({ status: 'done', doneNote: 'Took food' })));
    await assertSucceeds(updateDoc(doc(elder(), 'careRequests/h1'), step({ status: 'open' })));
    await assertFails(updateDoc(doc(member(), 'careRequests/h1'), step({ status: 'done' })));
    // Only prayer can be confidential.
    await assertFails(
      setDoc(doc(member(), 'careRequests/h2'), request('u-ann', 'p-ann', { kind: 'help', private: true })),
    );
  });
});

describe('finance', () => {
  it('keeps contributions from everyone but Treasurers and Admins, Elders included', async () => {
    await seed('contributions/R-1', { status: 'pending' });
    await assertSucceeds(getDoc(doc(treasurer(), 'contributions/R-1')));
    await assertSucceeds(getDoc(doc(admin(), 'contributions/R-1')));
    await assertFails(getDoc(doc(elder(), 'contributions/R-1')));
    await assertFails(getDoc(doc(usher(), 'contributions/R-1')));
    await assertFails(getDoc(doc(member(), 'contributions/R-1')));
  });

  it('accepts a receipt or a collection only as pending, under a number the phone made', async () => {
    const tr = treasurer();
    await assertSucceeds(setDoc(doc(tr, 'contributions/R2026-AB234'), contribution('u-tr1', 'R2026-AB234')));
    await assertSucceeds(setDoc(doc(tr, 'contributions/C2026-AB234'), contribution('u-tr1', 'C2026-AB234')));
    // The two who counted, by who they are on the roll.
    await assertSucceeds(
      setDoc(
        doc(tr, 'contributions/C2026-WTN22'),
        contribution('u-tr1', 'C2026-WTN22', { countedById: 'p-ann', verifiedById: 'p-bo' }),
      ),
    );
    // A visitor by name; a family's gift.
    await assertSucceeds(
      setDoc(
        doc(tr, 'contributions/R2026-VIS01'),
        contribution('u-tr1', 'R2026-VIS01', { personId: null, giverName: 'A Visitor' }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(tr, 'contributions/R2026-FAM01'),
        contribution('u-tr1', 'R2026-FAM01', { asFamily: true, familyId: 'f-ann' }),
      ),
    );
    // A family's gift handed in without saying by whom.
    await assertSucceeds(
      setDoc(
        doc(tr, 'contributions/R2026-FAM02'),
        contribution('u-tr1', 'R2026-FAM02', { personId: null, asFamily: true, familyId: 'f-ann' }),
      ),
    );
    const bad: [string, Record<string, unknown>][] = [
      ['R2026-BAD01', { status: 'approved' }],
      ['R2026-BAD02', { amount: -5 }],
      ['R2026-BAD03', { currency: 'USD' }],
      ['R2025-BAD04', { date: '2026-03-07' }], // year in the number does not match the date
      ['C2026-BAD05', { kind: 'receipt', personId: 'p-ann' }], // a receipt under a collection number
      ['R2026-BAD06', { personId: null }], // nobody named
      ['R2026-BAD07', { asFamily: true }], // family gift without the family
      ['R2026-BAD08', { createdBy: 'u-tr2' }],
      ['R2026-BAD10', { countedById: 'p-bo' }], // a receipt has no counters
      ['C2026-BAD11', { verifiedById: 7 }],
      ['R2026-BAD09', { phone: '0977' }],
      ['X-1', {}],
    ];
    for (const [id, extra] of bad) {
      try {
        await assertFails(
          setDoc(doc(tr, `contributions/${id}`), contribution('u-tr1', id.replace('X-1', 'R2026-XXXXX'), extra)),
        );
      } catch (e) {
        throw new Error(`${id} was accepted`, { cause: e });
      }
    }
    await assertFails(
      setDoc(doc(tr, 'contributions/C2026-BAD10'), contribution('u-tr1', 'C2026-BAD10', { personId: 'p-ann' })),
    );
    await assertFails(setDoc(doc(usher(), 'contributions/R2026-USH01'), contribution('u-usher', 'R2026-USH01')));
  });

  it('refuses a second write to the same number, so a retried receipt is not counted twice', async () => {
    // Different money from an entry that looks the same: only ever said, never denied.
    const sep = (id: string, separate: unknown) =>
      setDoc(doc(treasurer(), `contributions/${id}`), contribution('u-tr1', id, { separate }));
    await assertSucceeds(sep('R2026-SEPA2', true));
    await assertFails(sep('R2026-SEPA3', 'yes'));
    await assertSucceeds(setDoc(doc(treasurer(), 'contributions/R2026-TWICE'), contribution('u-tr1', 'R2026-TWICE')));
    await assertFails(setDoc(doc(treasurer(), 'contributions/R2026-TWICE'), contribution('u-tr1', 'R2026-TWICE')));
  });

  it('needs a second Treasurer, recently signed in, to approve or void (with a reason)', async () => {
    await seed('contributions/R2026-REV01', { ...contribution('u-tr1', 'R2026-REV01'), createdAt: Timestamp.now() });
    await seed('contributions/R2026-REV02', { ...contribution('u-tr1', 'R2026-REV02'), createdAt: Timestamp.now() });
    const review = (uid: string, status = 'approved', extra = {}) => ({
      status,
      reviewedBy: uid,
      reviewedAt: serverTimestamp(),
      ...extra,
    });
    const r1 = 'contributions/R2026-REV01';
    await assertFails(updateDoc(doc(treasurer(), r1), review('u-tr1')));
    await assertFails(updateDoc(doc(treasurer2(3600), r1), review('u-tr2')));
    await assertFails(updateDoc(doc(treasurer2(), r1), { ...review('u-tr2'), amount: 1 }));
    await assertSucceeds(updateDoc(doc(treasurer2(), r1), review('u-tr2')));
    await assertFails(updateDoc(doc(treasurer2(), r1), review('u-tr2', 'rejected', { reviewNote: 'x' })));
    const r2 = 'contributions/R2026-REV02';
    await assertFails(updateDoc(doc(treasurer2(), r2), review('u-tr2', 'rejected')));
    await assertSucceeds(
      updateDoc(doc(treasurer2(), r2), review('u-tr2', 'rejected', { reviewNote: 'Entered twice' })),
    );
  });

  it('lets whoever recorded an entry void it while it still waits, never approve it', async () => {
    const seedOne = (id: string) =>
      seed(`contributions/${id}`, { ...contribution('u-tr1', id), createdAt: Timestamp.now() });
    const review = (uid: string, status: string, extra = {}) => ({
      status,
      reviewedBy: uid,
      reviewedAt: serverTimestamp(),
      ...extra,
    });
    await seedOne('R2026-OWN01');
    const own = 'contributions/R2026-OWN01';
    // Their own: not approved by them, not voided without a reason, not changed in any other way.
    await assertFails(updateDoc(doc(treasurer(), own), review('u-tr1', 'approved')));
    await assertFails(updateDoc(doc(treasurer(), own), review('u-tr1', 'rejected')));
    await assertFails(
      updateDoc(doc(treasurer(), own), { ...review('u-tr1', 'rejected', { reviewNote: 'x' }), amount: 1 }),
    );
    await assertFails(updateDoc(doc(treasurer(), own), review('u-tr2', 'rejected', { reviewNote: 'Wrong amount' })));
    await assertSucceeds(updateDoc(doc(treasurer(), own), review('u-tr1', 'rejected', { reviewNote: 'Wrong amount' })));
    // Once voided (or confirmed) it stays as it is.
    await assertFails(updateDoc(doc(treasurer(), own), review('u-tr1', 'rejected', { reviewNote: 'Again' })));
    await seedOne('R2026-OWN02');
    await assertSucceeds(updateDoc(doc(treasurer2(), 'contributions/R2026-OWN02'), review('u-tr2', 'approved')));
    await assertFails(
      updateDoc(doc(treasurer(), 'contributions/R2026-OWN02'), review('u-tr1', 'rejected', { reviewNote: 'Too late' })),
    );
    // Someone who is not a Treasurer voids nothing.
    await seedOne('R2026-OWN03');
    await assertFails(
      updateDoc(doc(elder(), 'contributions/R2026-OWN03'), review('u-elder', 'rejected', { reviewNote: 'No' })),
    );
  });

  it('never deletes a contribution', async () => {
    await seed('contributions/R2026-DEL01', { status: 'pending' });
    await assertFails(deleteDoc(doc(admin(), 'contributions/R2026-DEL01')));
  });
});

describe('requests for money', () => {
  const deacon = () => db('u-deacon', { roles: ['member', 'deacon'], personId: 'p-deacon' });
  const elder2 = () => db('u-elder2', { roles: ['member', 'elder'], personId: 'p-elder2' });
  const both = () => db('u-both', { roles: ['member', 'elder', 'treasurer'], personId: 'p-both' });
  const ask = (uid: string, id: string, extra: Record<string, unknown> = {}) => ({
    purpose: 'Chairs for the hall',
    amount: 900,
    neededBy: '2026-12-20',
    department: 'Deacons',
    fund: 'Equipment',
    requesterName: 'Dan Deacon',
    date: `${id.split('-')[1]}-12-12`,
    ...routeOf(Number(extra.amount ?? 900)),
    status: 'submitted',
    requestedBy: uid,
    createdAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });
  const approve = (ids: string[], names: string[], status = 'submitted') => ({
    approverIds: ids,
    approverNames: names,
    status,
    decidedAt: serverTimestamp(),
  });

  it('lets a leader ask, but not a plain member; the route must follow the rules', async () => {
    await assertSucceeds(setDoc(doc(deacon(), 'expenseRequests/REQ-2026-AB234'), ask('u-deacon', 'REQ-2026-AB234')));
    await assertFails(setDoc(doc(member(), 'expenseRequests/REQ-2026-AB235'), ask('u-ann', 'REQ-2026-AB235')));
    // A large request is not approved by its asker, nor routed straight to the Treasury or to one Elder.
    await assertFails(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-AB236'),
        ask('u-deacon', 'REQ-2026-AB236', { status: 'approved' }),
      ),
    );
    await assertFails(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-AB239'),
        ask('u-deacon', 'REQ-2026-AB239', { route: 'direct', need: 0 }),
      ),
    );
    await assertFails(
      setDoc(doc(deacon(), 'expenseRequests/REQ-2026-AB240'), ask('u-deacon', 'REQ-2026-AB240', { need: 1 })),
    );
    await assertFails(
      setDoc(doc(deacon(), 'expenseRequests/REQ-2026-AB237'), ask('u-deacon', 'REQ-2026-AB237', { amount: 0 })),
    );
    await assertFails(setDoc(doc(deacon(), 'expenseRequests/X-1'), ask('u-deacon', 'REQ-2026-AB238')));
    // Small, or routine: straight to the Treasury, approved at once.
    await assertSucceeds(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-SMAL1'),
        ask('u-deacon', 'REQ-2026-SMAL1', { amount: 450, status: 'approved' }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-FUEL1'),
        ask('u-deacon', 'REQ-2026-FUEL1', { amount: 1200, ...routeOf(100, false, 'Fuel'), status: 'approved' }),
      ),
    );
    // A Treasurer's own large request goes to another Treasurer.
    await assertSucceeds(
      setDoc(
        doc(treasurer(), 'expenseRequests/REQ-2026-TRES1'),
        ask('u-tr1', 'REQ-2026-TRES1', { ...routeOf(900, true) }),
      ),
    );
    await assertFails(setDoc(doc(treasurer(), 'expenseRequests/REQ-2026-TRES2'), ask('u-tr1', 'REQ-2026-TRES2')));
    // The asker sees their own; another leader does not; Treasurer and Elders see all.
    await assertSucceeds(getDoc(doc(deacon(), 'expenseRequests/REQ-2026-AB234')));
    await assertFails(getDoc(doc(usher(), 'expenseRequests/REQ-2026-AB234')));
    await assertSucceeds(getDoc(doc(treasurer(), 'expenseRequests/REQ-2026-AB234')));
    await assertSucceeds(getDoc(doc(elder(), 'expenseRequests/REQ-2026-AB234')));
  });

  it('needs two different Elders, each once; then a Treasurer pays it', async () => {
    const id = 'expenseRequests/REQ-2026-FLOW2';
    await seed(id, { ...ask('u-deacon', 'REQ-2026-FLOW2'), createdAt: Timestamp.now() });
    // A Treasurer cannot approve an Elders' request; one Elder does not make it approved.
    await assertFails(updateDoc(doc(treasurer(), id), approve(['u-tr1'], ['Tess'])));
    await assertFails(updateDoc(doc(elder(), id), approve(['u-elder'], ['Eli'], 'approved')));
    const oldElder = db('u-elder', { roles: ['member', 'elder'], personId: 'p-elder', signedInAgo: 3600 });
    await assertFails(updateDoc(doc(oldElder, id), approve(['u-elder'], ['Eli'])));
    await assertSucceeds(updateDoc(doc(elder(), id), approve(['u-elder'], ['Eli'])));
    // The same Elder twice does not count; nor can one approve in another's name.
    await assertFails(updateDoc(doc(elder(), id), approve(['u-elder', 'u-elder'], ['Eli', 'Eli'], 'approved')));
    await assertFails(updateDoc(doc(elder2(), id), approve(['u-elder', 'u-other'], ['Eli', 'Ola'], 'approved')));
    await assertFails(updateDoc(doc(elder2(), id), approve(['u-elder', 'u-elder2'], ['Eli', 'Ed'])));
    await assertSucceeds(updateDoc(doc(elder2(), id), approve(['u-elder', 'u-elder2'], ['Eli', 'Ed'], 'approved')));
    // Paid by a Treasurer, with the date and method.
    const paid = (extra: Record<string, unknown>) => ({
      status: 'paid',
      paidBy: 'u-tr1',
      paidName: 'Tess',
      paidAt: serverTimestamp(),
      ...extra,
    });
    await assertFails(updateDoc(doc(treasurer(), id), paid({ paidMethod: 'Cash' })));
    await assertSucceeds(updateDoc(doc(treasurer(), id), paid({ paidDate: '2026-12-13', paidMethod: 'Cash' })));
    await assertFails(deleteDoc(doc(admin(), id)));
  });

  it('lets another Treasurer approve a Treasurer’s request; declining says why; a waiting small one is sent on', async () => {
    const tr = 'expenseRequests/REQ-2026-TRES3';
    await seed(tr, { ...ask('u-tr1', 'REQ-2026-TRES3', routeOf(900, true)), createdAt: Timestamp.now() });
    await assertFails(updateDoc(doc(treasurer(), tr), approve(['u-tr1'], ['Tess'], 'approved')));
    await assertFails(updateDoc(doc(elder(), tr), approve(['u-elder'], ['Eli'], 'approved')));
    await assertSucceeds(updateDoc(doc(treasurer2(), tr), approve(['u-tr2'], ['Tom'], 'approved')));
    const dn = 'expenseRequests/REQ-2026-DECL1';
    await seed(dn, { ...ask('u-deacon', 'REQ-2026-DECL1'), createdAt: Timestamp.now() });
    const decline = (note: string) => ({
      status: 'rejected',
      declineBy: 'u-elder',
      declineName: 'Eli',
      declineNote: note,
      decidedAt: serverTimestamp(),
    });
    await assertFails(updateDoc(doc(elder(), dn), decline('')));
    await assertFails(updateDoc(doc(deacon(), dn), { ...decline('Mine'), declineBy: 'u-deacon' }));
    await assertSucceeds(updateDoc(doc(elder(), dn), decline('Use the old chairs')));
    // A slip of the finger: whoever declined takes it back within ten minutes, and nobody else.
    const undo = {
      status: 'submitted',
      declineBy: deleteField(),
      declineName: deleteField(),
      declineNote: deleteField(),
      decidedAt: deleteField(),
    };
    await assertFails(updateDoc(doc(elder2(), dn), undo));
    await assertFails(updateDoc(doc(elder(), dn), { ...undo, amount: 1 }));
    await assertFails(updateDoc(doc(elder(), dn), { status: 'submitted' }));
    await assertSucceeds(updateDoc(doc(elder(), dn), undo));
    // It waits again as it did: it can be decided afresh.
    await assertSucceeds(updateDoc(doc(elder(), dn), decline('Use the old chairs')));
    // After ten minutes it stays declined.
    const old = 'expenseRequests/REQ-2026-DECL2';
    await seed(old, {
      ...ask('u-deacon', 'REQ-2026-DECL2'),
      createdAt: Timestamp.now(),
      status: 'rejected',
      declineBy: 'u-elder',
      declineName: 'Eli',
      declineNote: 'No',
      decidedAt: Timestamp.fromMillis(Date.now() - 11 * 60_000),
    });
    await assertFails(updateDoc(doc(elder(), old), undo));
    // A small request waiting for the money: the Treasury sends it on once it is in.
    const sm = 'expenseRequests/REQ-2026-SMAL2';
    await seed(sm, { ...ask('u-deacon', 'REQ-2026-SMAL2', { amount: 300 }), createdAt: Timestamp.now() });
    await assertFails(updateDoc(doc(usher(), sm), { status: 'approved', decidedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(treasurer(), sm), { status: 'approved', decidedAt: serverTimestamp() }));
  });

  it('refuses to let the asker decide their own request', async () => {
    const id = 'expenseRequests/REQ-2026-OWN22';
    await seed(id, { ...ask('u-both', 'REQ-2026-OWN22', routeOf(900, true)), createdAt: Timestamp.now() });
    await assertFails(updateDoc(doc(both(), id), approve(['u-both'], ['Bo'], 'approved')));
  });

  it('keeps the approval rules for the Admin, and the Treasury summary for the server', async () => {
    const rules = {
      threshold: 300,
      eldersNeeded: 1,
      routine: ['Fuel'],
      openingBalance: 2500,
      openingDate: '2026-12-01',
      updatedBy: 'u-admin',
      updatedAt: serverTimestamp(),
      ...meta(),
    };
    await assertFails(setDoc(doc(treasurer(), 'config/approvals'), rules));
    await assertFails(setDoc(doc(admin(), 'config/approvals'), { ...rules, eldersNeeded: 0 }));
    await assertSucceeds(setDoc(doc(admin(), 'config/approvals'), rules));
    // Then one Elder is enough above K 300, and K 450 is no longer small.
    await assertSucceeds(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-RULE1'),
        ask('u-deacon', 'REQ-2026-RULE1', { amount: 450, route: 'elders', need: 1 }),
      ),
    );
    await assertFails(
      setDoc(
        doc(deacon(), 'expenseRequests/REQ-2026-RULE2'),
        ask('u-deacon', 'REQ-2026-RULE2', { amount: 450, route: 'direct', need: 0 }),
      ),
    );
    await seed('treasury/summary', { cash: 100 });
    await assertSucceeds(getDoc(doc(elder(), 'treasury/summary')));
    await assertSucceeds(getDoc(doc(deacon(), 'treasury/summary')));
    await assertFails(getDoc(doc(member(), 'treasury/summary')));
    await assertFails(setDoc(doc(admin(), 'treasury/summary'), { cash: 1 }));
  });
});

describe('pledges', () => {
  it('lets the Treasury record a pledge, change its amount or close it, never delete it', async () => {
    const pledge = (extra: Record<string, unknown> = {}) => ({
      giverName: 'Ann Banda',
      personId: 'p-ann',
      familyId: null,
      fund: 'Building Fund',
      planId: null,
      amount: 1000,
      date: '2026-12-12',
      note: null,
      status: 'open',
      createdBy: 'u-tr1',
      createdAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertFails(setDoc(doc(elder(), 'pledges/pl1'), pledge()));
    await assertFails(setDoc(doc(treasurer(), 'pledges/pl1'), pledge({ amount: 0 })));
    await assertSucceeds(setDoc(doc(treasurer(), 'pledges/pl1'), pledge()));
    const upd = { updatedBy: 'u-tr1', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(updateDoc(doc(treasurer(), 'pledges/pl1'), { amount: 1200, ...upd }));
    await assertSucceeds(updateDoc(doc(treasurer(), 'pledges/pl1'), { status: 'closed', ...upd }));
    await assertFails(updateDoc(doc(treasurer(), 'pledges/pl1'), { giverName: 'Someone else', ...upd }));
    await assertFails(deleteDoc(doc(treasurer(), 'pledges/pl1')));
    await assertFails(getDoc(doc(elder(), 'pledges/pl1')));
  });
});

describe('library items', () => {
  it('lists recordings and documents for members (leaders-only for leaders); Elders add them', async () => {
    const item = (uid: string, extra: Record<string, unknown> = {}) => ({
      kind: 'recording',
      title: 'Always be happy',
      date: '2026-12-12',
      service: 'Sabbath Service',
      path: 'library/i1/sermon.mp3',
      size: 1000,
      contentType: 'audio/mpeg',
      leadersOnly: false,
      uploadedBy: uid,
      uploadedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'libraryItems/i1'), item('u-elder')));
    await assertSucceeds(getDoc(doc(member(), 'libraryItems/i1')));
    await assertFails(setDoc(doc(usher(), 'libraryItems/i2'), item('u-usher', { path: 'library/i2/x.mp3' })));
    await assertFails(setDoc(doc(elder(), 'libraryItems/i3'), item('u-elder', { path: 'library/other/x.mp3' })));
    await seed('libraryItems/i4', { ...item('u-elder', { path: 'library/i4/m.pdf' }), leadersOnly: true });
    await assertFails(getDoc(doc(member(), 'libraryItems/i4')));
    await assertSucceeds(getDoc(doc(usher(), 'libraryItems/i4')));
    await assertSucceeds(deleteDoc(doc(elder(), 'libraryItems/i1')));
  });

  it('keeps video links (no file) from Elders', async () => {
    const video = (extra: Record<string, unknown> = {}) => ({
      kind: 'video',
      title: 'Sabbath sermon',
      date: '2026-12-12',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      leadersOnly: false,
      uploadedBy: 'u-elder',
      uploadedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'libraryItems/v1'), video()));
    await assertFails(setDoc(doc(elder(), 'libraryItems/v2'), video({ url: 'javascript:alert(1)' })));
    await assertFails(setDoc(doc(elder(), 'libraryItems/v3'), video({ path: 'library/v3/x.mp4' })));
    await assertFails(setDoc(doc(elder(), 'libraryItems/v4'), video({ kind: 'recording' })));
  });
});

describe('devotions', () => {
  it('shows the day and the theme to everyone; Elders write them', async () => {
    const day = (uid: string, extra: Record<string, unknown> = {}) => ({
      date: '2026-12-14',
      scripture: 'Psalm 23',
      title: 'The Lord is my shepherd',
      body: 'He restores my soul.',
      prayer: null,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'devotions/2026-12-14'), day('u-elder')));
    await assertSucceeds(getDoc(doc(member(), 'devotions/2026-12-14')));
    await assertFails(setDoc(doc(usher(), 'devotions/2026-12-15'), day('u-usher', { date: '2026-12-15' })));
    await assertFails(setDoc(doc(elder(), 'devotions/2026-12-16'), day('u-elder')));
    const theme = { month: '2026-12', title: 'Walking in the Spirit', scripture: 'Galatians 5:16', body: null };
    await assertSucceeds(
      setDoc(doc(elder(), 'devotionThemes/2026-12'), {
        ...theme,
        updatedBy: 'u-elder',
        updatedAt: serverTimestamp(),
        ...meta(),
      }),
    );
    await assertSucceeds(getDoc(doc(member(), 'devotionThemes/2026-12')));
    await assertSucceeds(deleteDoc(doc(elder(), 'devotions/2026-12-14')));
  });
});

describe('birthdays', () => {
  it('shows day and month to everyone; ushers or the person themself keep them', async () => {
    const b = (uid: string, extra: Record<string, unknown> = {}) => ({
      name: 'Ann Banda',
      md: '03-14',
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(member(), 'birthdays/p-ann'), b('u-ann')));
    await assertSucceeds(getDoc(doc(member(), 'birthdays/p-ann')));
    await assertFails(setDoc(doc(member(), 'birthdays/p-other'), b('u-ann')));
    await assertSucceeds(setDoc(doc(usher(), 'birthdays/p-other'), b('u-usher', { name: 'Other' })));
    // Never the year.
    await assertFails(setDoc(doc(member(), 'birthdays/p-ann'), b('u-ann', { md: '1990-03-14' })));
    await assertFails(setDoc(doc(member(), 'birthdays/p-ann'), b('u-ann', { year: 1990 })));
    await assertFails(setDoc(doc(member(), 'birthdays/p-ann'), b('u-ann', { md: '13-01' })));
  });
});

describe('a person’s own pledges', () => {
  it('are for that person alone, and written only by the server', async () => {
    await seed('myPledges/p-ann', {
      pledges: [{ fund: 'Building Fund', amount: 500, given: 200, date: '2026-12-01' }],
    });
    await assertSucceeds(getDoc(doc(member(), 'myPledges/p-ann')));
    await assertFails(getDoc(doc(usher(), 'myPledges/p-ann')));
    await assertFails(getDoc(doc(elder(), 'myPledges/p-ann')));
    await assertFails(getDoc(doc(treasurer(), 'myPledges/p-ann')));
    await assertFails(setDoc(doc(member(), 'myPledges/p-ann'), { pledges: [] }));
  });
});

describe('away dates', () => {
  it('lets each person say when they are away; everyone signed in sees it', async () => {
    const a = (uid: string, extra: Record<string, unknown> = {}) => ({
      name: 'Ann Banda',
      from: '2026-12-28',
      to: '2027-01-03',
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(member(), 'away/p-ann'), a('u-ann')));
    await assertSucceeds(getDoc(doc(usher(), 'away/p-ann')));
    await assertFails(getDoc(doc(anon(), 'away/p-ann')));
    await assertFails(setDoc(doc(member(), 'away/p-other'), a('u-ann')));
    await assertSucceeds(setDoc(doc(usher(), 'away/p-other'), a('u-usher', { name: 'Other' })));
    // Real dates, the first not after the last, and nothing else.
    await assertFails(setDoc(doc(member(), 'away/p-ann'), a('u-ann', { from: 'soon' })));
    await assertFails(setDoc(doc(member(), 'away/p-ann'), a('u-ann', { from: '2027-01-05' })));
    await assertFails(setDoc(doc(member(), 'away/p-ann'), a('u-ann', { where: 'Lusaka' })));
    await assertSucceeds(setDoc(doc(member(), 'away/p-ann'), a('u-ann', { also: ['2027-02-01/2027-02-05'] })));
    await assertFails(setDoc(doc(member(), 'away/p-ann'), a('u-ann', { also: 'February' })));
    await assertSucceeds(deleteDoc(doc(member(), 'away/p-ann')));
    await assertFails(deleteDoc(doc(member(), 'away/p-other')));
  });
});

describe('places on a card', () => {
  it('lets someone who sees the card take a place while one is left, and nothing more', async () => {
    await seed('plans/pp', {
      title: 'Overnight',
      kind: 'event',
      status: 'planning',
      date: '2027-12-31',
      open: true,
      show: { tasks: 'everyone' },
      members: {},
      memberIds: [],
    });
    const who = (id: string, name: string) => ({ id, personId: id, name, confirmed: 'Yes', needsT: false, tAmt: null });
    await seed('plans/pp/tasks/cook', {
      title: 'Cooking',
      type: 'general',
      done: false,
      order: 10,
      d: { need: 2 },
      people: [who('p-zed', 'Zed')],
      whoIds: ['p-zed'],
      whoOthers: [],
    });
    const take = (extra: Record<string, unknown> = {}) => ({
      people: [who('p-zed', 'Zed'), who('p-ann', 'Ann Banda')],
      whoIds: ['p-zed', 'p-ann'],
      ...meta(),
      ...extra,
    });
    const card = () => doc(member(), 'plans/pp/tasks/cook');
    // Not with anything else changed, nor for someone else, nor in place of another.
    await assertFails(setDoc(card(), take({ title: 'Mine' }), { merge: true }));
    await assertFails(setDoc(card(), take({ d: { need: 9 } }), { merge: true }));
    await assertFails(setDoc(card(), take({ whoIds: ['p-zed', 'p-other'] }), { merge: true }));
    await assertFails(
      setDoc(card(), take({ whoIds: ['p-ann'], people: [who('p-ann', 'Ann Banda')] }), { merge: true }),
    );
    await assertSucceeds(setDoc(card(), take(), { merge: true }));
    // They give the place back (themselves only), and take it again.
    await assertFails(
      setDoc(card(), { people: [who('p-ann', 'Ann Banda')], whoIds: ['p-ann'], ...meta() }, { merge: true }),
    );
    await assertSucceeds(
      setDoc(card(), { people: [who('p-zed', 'Zed')], whoIds: ['p-zed'], ...meta() }, { merge: true }),
    );
    await assertSucceeds(setDoc(card(), take(), { merge: true }));
    // Full now: the next person is turned away.
    await assertFails(
      setDoc(
        doc(care(), 'plans/pp/tasks/cook'),
        {
          people: [who('p-zed', 'Zed'), who('p-ann', 'Ann Banda'), who('p-care', 'Cy')],
          whoIds: ['p-zed', 'p-ann', 'p-care'],
          ...meta(),
        },
        { merge: true },
      ),
    );
  });

  it('keeps a card that is not shown to everyone closed to those outside its team', async () => {
    await seed('plans/pq', {
      title: 'Elders only',
      kind: 'event',
      status: 'planning',
      date: '2027-12-31',
      open: false,
      members: {},
      memberIds: [],
    });
    await seed('plans/pq/tasks/c', {
      title: 'Cooking',
      type: 'general',
      done: false,
      order: 10,
      d: { need: 2 },
      people: [],
      whoIds: [],
      whoOthers: [],
    });
    await assertFails(
      setDoc(
        doc(member(), 'plans/pq/tasks/c'),
        {
          people: [{ id: 'p-ann', personId: 'p-ann', name: 'Ann Banda', confirmed: 'Yes', needsT: false, tAmt: null }],
          whoIds: ['p-ann'],
          ...meta(),
        },
        { merge: true },
      ),
    );
  });
});

describe('volunteer roster', () => {
  it('lets Elders keep who serves where; members only read it', async () => {
    const entry = (uid: string, extra: Record<string, unknown> = {}) => ({
      personId: 'p-ann',
      deptId: 'DPT-3',
      role: 'Treasurer',
      active: true,
      start: '2026-12-12',
      end: null,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'roster/r1'), entry('u-elder')));
    await assertSucceeds(getDoc(doc(member(), 'roster/r1')));
    await assertFails(setDoc(doc(usher(), 'roster/r2'), entry('u-usher')));
    await assertFails(setDoc(doc(elder(), 'roster/r3'), entry('u-elder', { start: 'soon' })));
    await assertFails(deleteDoc(doc(usher(), 'roster/r1')));
    await assertSucceeds(deleteDoc(doc(elder(), 'roster/r1')));
  });
});

describe('asset register', () => {
  it('lets Deacons keep the register; Elders and the Treasury see it; nobody deletes', async () => {
    const deacon = db('u-deacon', { roles: ['member', 'deacon'], personId: 'p-deacon' });
    const item = (uid: string, extra: Record<string, unknown> = {}) => ({
      no: 'AST-AB234',
      name: 'Plastic chairs',
      category: 'Furniture',
      qty: 125,
      condition: 'Good',
      value: 150,
      planCost: 0,
      planStatus: null,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(deacon, 'assets/a1'), item('u-deacon')));
    await assertSucceeds(getDoc(doc(elder(), 'assets/a1')));
    await assertSucceeds(getDoc(doc(treasurer(), 'assets/a1')));
    await assertFails(getDoc(doc(usher(), 'assets/a1')));
    await assertFails(setDoc(doc(elder(), 'assets/a2'), item('u-elder')));
    await assertFails(setDoc(doc(deacon, 'assets/a3'), item('u-deacon', { condition: 'Stolen?' })));
    await assertFails(setDoc(doc(deacon, 'assets/a4'), item('u-deacon', { qty: 1.5 })));
    await assertFails(deleteDoc(doc(admin(), 'assets/a1')));
  });
});

describe('messages after a service', () => {
  it('lets Elders record a WhatsApp sent, once per person and service', async () => {
    const id = '2026-12-12~sabbath-service_p-ann_whatsapp';
    const log = (uid: string) => ({
      serviceId: '2026-12-12~sabbath-service',
      personId: 'p-ann',
      channel: 'whatsapp',
      audience: 'came',
      by: uid,
      sentAt: serverTimestamp(),
      ...meta(),
    });
    await assertSucceeds(setDoc(doc(elder(), `messageLog/${id}`), log('u-elder')));
    await assertSucceeds(getDoc(doc(elder(), `messageLog/${id}`)));
    await assertFails(setDoc(doc(usher(), `messageLog/${id}`), log('u-usher')));
    await assertFails(setDoc(doc(elder(), 'messageLog/other-id'), log('u-elder')));
    await assertFails(getDoc(doc(member(), `messageLog/${id}`)));
  });

  it('lets ushers thank those who came, only while an Admin has switched it on', async () => {
    const sid = '2026-12-12~sabbath-service';
    const log = (audience: string) => ({
      serviceId: sid,
      personId: 'p-ben',
      channel: 'whatsapp',
      audience,
      by: 'u-usher',
      sentAt: serverTimestamp(),
      ...meta(),
    });
    const id = `messageLog/${sid}_p-ben_whatsapp`;
    // Off (nothing set), and after the date has passed.
    await assertFails(setDoc(doc(usher(), id), log('came')));
    await seed('config/messaging', { ushersUntil: Timestamp.fromMillis(Date.now() - 60_000) });
    await assertFails(setDoc(doc(usher(), id), log('came')));
    // Only an Admin sets it, and only as a time (or none).
    const until = Timestamp.fromMillis(Date.now() + 86_400_000);
    await assertFails(setDoc(doc(elder(), 'config/messaging'), { ushersUntil: until }));
    await assertFails(setDoc(doc(admin(), 'config/messaging'), { ushersUntil: 'always' }));
    await assertFails(setDoc(doc(admin(), 'config/messaging'), { ushersUntil: until, anything: 1 }));
    await assertSucceeds(
      setDoc(doc(admin(), 'config/messaging'), {
        ushersUntil: until,
        updatedBy: 'u-admin',
        updatedAt: serverTimestamp(),
      }),
    );
    // On: ushers thank those who came, and see who has been thanked; nothing else.
    await assertSucceeds(setDoc(doc(usher(), id), log('came')));
    await assertSucceeds(getDoc(doc(usher(), id)));
    await assertFails(setDoc(doc(usher(), `messageLog/${sid}_p-ben_whatsapp`), log('missed')));
    await assertFails(setDoc(doc(member(), id), { ...log('came'), by: 'u-member' }));
    // Switched off again.
    await assertSucceeds(setDoc(doc(admin(), 'config/messaging'), { ushersUntil: null }));
    await assertFails(setDoc(doc(usher(), id), log('came')));
  });
});

describe('cell meetings', () => {
  const mod = () => db('u-mod', { roles: ['member'], personId: 'p-mod' });
  const inCell = () => db('u-in', { roles: ['member'], personId: 'p-in' });
  const cell = (uid: string, extra: Record<string, unknown> = {}) => ({
    name: 'Kyawama',
    area: 'Kyawama',
    day: 4,
    time: '18:00',
    leaders: [{ id: 'p-mod', name: 'Mo Moderator', role: 'Moderator' }],
    leaderIds: ['p-mod'],
    members: [
      { id: 'p-mod', name: 'Mo Moderator' },
      { id: 'p-in', name: 'Ina Member' },
    ],
    memberIds: ['p-mod', 'p-in'],
    hosts: ['The Banda home'],
    next: null,
    active: true,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });
  const meeting = (uid: string, extra: Record<string, unknown> = {}) => ({
    date: '2027-01-07',
    host: 'The Banda home',
    place: '',
    present: ['p-mod'],
    visitors: ['A friend'],
    prayer: 'For the sick',
    note: '',
    reported: false,
    by: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });

  it('lets Elders set cells up; its leaders keep its people, homes and day; its members see it', async () => {
    const c = 'cells/c1';
    await assertFails(setDoc(doc(mod(), c), cell('u-mod')));
    await assertFails(setDoc(doc(elder(), c), cell('u-elder', { day: 9 })));
    await assertFails(setDoc(doc(elder(), c), cell('u-elder', { memberIds: ['p-mod'] })));
    await assertSucceeds(setDoc(doc(elder(), c), cell('u-elder')));
    // Seen by its leaders and members and the Elders; by nobody else.
    await assertSucceeds(getDoc(doc(mod(), c)));
    await assertSucceeds(getDoc(doc(inCell(), c)));
    await assertFails(getDoc(doc(member(), c)));
    await assertFails(getDoc(doc(usher(), c)));
    // Its moderator: the homes, the day, the next meeting and its people; not its name or its leaders.
    await assertSucceeds(
      setDoc(
        doc(mod(), c),
        cell('u-mod', {
          hosts: ['The Banda home', 'The Zulu home'],
          day: 2,
          next: { date: '2027-01-12', host: 'The Zulu home', place: '' },
        }),
      ),
    );
    await assertFails(setDoc(doc(mod(), c), cell('u-mod', { name: 'Mine' })));
    await assertFails(setDoc(doc(mod(), c), cell('u-mod', { leaders: [], leaderIds: [] })));
    await assertFails(setDoc(doc(mod(), c), cell('u-mod', { active: false })));
    // A member changes nothing, and only an Elder removes it.
    await assertFails(setDoc(doc(inCell(), c), cell('u-in', { hosts: [] })));
    await assertFails(deleteDoc(doc(mod(), c)));
  });

  it('keeps who came and the prayer requests to the cell’s leaders and the Elders', async () => {
    await seed('cells/c2', cell('u-elder'));
    const m = 'cells/c2/meetings/2027-01-07';
    await assertFails(setDoc(doc(inCell(), m), meeting('u-in')));
    await assertFails(setDoc(doc(usher(), m), meeting('u-usher')));
    await assertFails(setDoc(doc(mod(), m), meeting('u-mod', { date: '2027-01-08' })));
    await assertFails(setDoc(doc(mod(), m), meeting('u-mod', { prayer: 'x'.repeat(1501) })));
    await assertSucceeds(setDoc(doc(mod(), m), meeting('u-mod')));
    await assertSucceeds(setDoc(doc(mod(), m), meeting('u-mod', { present: ['p-mod', 'p-in'], reported: true })));
    await assertSucceeds(getDoc(doc(mod(), m)));
    await assertSucceeds(getDoc(doc(elder(), m)));
    await assertFails(getDoc(doc(inCell(), m)));
    await assertFails(getDoc(doc(member(), m)));
    // A moderator of another cell sees nothing of this one.
    await seed(
      'cells/c3',
      cell('u-elder', { leaders: [{ id: 'p-other', name: 'O', role: 'Moderator' }], leaderIds: ['p-other'] }),
    );
    const other = () => db('u-other', { roles: ['member'], personId: 'p-other' });
    await assertFails(getDoc(doc(other(), m)));
    await assertFails(deleteDoc(doc(mod(), m)));
  });
});

describe('the week’s lesson for the cells', () => {
  const mod = () => db('u-mod', { roles: ['member'], personId: 'p-mod' });
  const sunday = (daysOn: number) => {
    const d = new Date(Date.now() + daysOn * 86_400_000);
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.toISOString().slice(0, 10);
  };
  const lesson = (week: string, uid = 'u-elder', extra: Record<string, unknown> = {}) => ({
    week,
    title: 'Abiding in the vine',
    readings: 'John 15:1-11',
    bigIdea: '',
    points: 'What does it mean to abide?',
    prayerPoints: '',
    study: 'Read the passage together.',
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });
  const notes = (uid = 'u-elder') => ({
    notes: 'Open with a song.',
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
  });

  it('is posted by the Elders; moderators see it and the weeks ahead; members once its week begins', async () => {
    const past = sunday(-14);
    const ahead = sunday(14);
    await seed('cellLeaders/p-mod', { cellId: 'c1' });
    // Only Elders post, and only under the week it is for.
    await assertFails(setDoc(doc(mod(), `cellLessons/${past}`), lesson(past, 'u-mod')));
    await assertFails(setDoc(doc(elder(), `cellLessons/${past}`), lesson(ahead)));
    await assertFails(setDoc(doc(elder(), `cellLessons/${past}`), lesson(past, 'u-elder', { title: '' })));
    await assertSucceeds(setDoc(doc(elder(), `cellLessons/${past}`), lesson(past)));
    await assertSucceeds(setDoc(doc(elder(), `cellLessons/${ahead}`), lesson(ahead)));
    await assertSucceeds(setDoc(doc(elder(), `cellLessons/${ahead}/leader/notes`), notes()));
    await assertFails(setDoc(doc(mod(), `cellLessons/${ahead}/leader/notes`), notes('u-mod')));
    // A member: the week that has begun, not the one ahead, and never the moderators' notes.
    await assertSucceeds(getDoc(doc(member(), `cellLessons/${past}`)));
    await assertFails(getDoc(doc(member(), `cellLessons/${ahead}`)));
    await assertFails(getDoc(doc(member(), `cellLessons/${ahead}/leader/notes`)));
    await assertFails(getDoc(doc(member(), `cellLessons/${past}/leader/notes`)));
    // A moderator: the weeks ahead too, with the notes.
    await assertSucceeds(getDoc(doc(mod(), `cellLessons/${ahead}`)));
    await assertSucceeds(getDoc(doc(mod(), `cellLessons/${ahead}/leader/notes`)));
    await assertFails(deleteDoc(doc(mod(), `cellLessons/${ahead}`)));
  });

  it('lets an Admin set the theme for the year, for everyone to read', async () => {
    const theme = {
      year: 2027,
      text: 'From Prison to Palace',
      verse: '',
      updatedBy: 'u-admin',
      updatedAt: serverTimestamp(),
    };
    await assertFails(setDoc(doc(elder(), 'config/theme'), { ...theme, updatedBy: 'u-elder' }));
    await assertFails(setDoc(doc(admin(), 'config/theme'), { ...theme, text: 'x'.repeat(121) }));
    await assertFails(setDoc(doc(admin(), 'config/theme'), { ...theme, year: 'this year' }));
    await assertSucceeds(setDoc(doc(admin(), 'config/theme'), theme));
    await assertSucceeds(getDoc(doc(member(), 'config/theme')));
  });

  it('keeps who leads a cell for the Elders to set', async () => {
    const who = { cellId: 'c1', updatedBy: 'u-elder', updatedAt: serverTimestamp(), ...meta() };
    await assertFails(setDoc(doc(mod(), 'cellLeaders/p-mod'), { ...who, updatedBy: 'u-mod' }));
    await assertSucceeds(setDoc(doc(elder(), 'cellLeaders/p-mod'), who));
    await assertSucceeds(getDoc(doc(mod(), 'cellLeaders/p-mod')));
    await assertFails(getDoc(doc(member(), 'cellLeaders/p-mod')));
    await assertSucceeds(deleteDoc(doc(elder(), 'cellLeaders/p-mod')));
  });
});

describe('personal preferences', () => {
  it('keeps hymn favourites private to the account', async () => {
    const prefs = { favourites: ['z:12', 'sdah:100'], updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(setDoc(doc(member(), 'userPrefs/u-ann'), prefs));
    await assertSucceeds(getDoc(doc(member(), 'userPrefs/u-ann')));
    await assertFails(getDoc(doc(elder(), 'userPrefs/u-ann')));
    await assertFails(setDoc(doc(member(), 'userPrefs/u-other'), prefs));
    await assertFails(setDoc(doc(member(), 'userPrefs/u-ann'), { ...prefs, roles: ['admin'] }));
    // Auto DJ's likes and listening history.
    await assertSucceeds(
      setDoc(
        doc(member(), 'userPrefs/u-ann'),
        { like: { '12': 1 }, heard: { '12': [1, 0, 29000000] }, updatedAt: serverTimestamp(), ...meta() },
        { merge: true },
      ),
    );
    await assertFails(
      setDoc(
        doc(member(), 'userPrefs/u-ann'),
        { like: 'all', updatedAt: serverTimestamp(), ...meta() },
        { merge: true },
      ),
    );
  });
});

describe('content and settings', () => {
  it("lets Elders set a hymn's line timing for everyone", async () => {
    const t = {
      tune: 'tunes/cis/12.mid',
      idx: [0, 7, 14, 21],
      updatedBy: 'u-elder',
      updatedAt: serverTimestamp(),
      ...meta(),
    };
    await assertSucceeds(setDoc(doc(elder(), 'hymnTiming/12'), t));
    await assertSucceeds(getDoc(doc(member(), 'hymnTiming/12')));
    await assertFails(setDoc(doc(usher(), 'hymnTiming/13'), { ...t, updatedBy: 'u-usher' }));
    await assertFails(setDoc(doc(elder(), 'hymnTiming/14'), { ...t, updatedBy: 'u-ann' }));
    await assertFails(setDoc(doc(elder(), 'hymnTiming/x'), t));
    await assertFails(setDoc(doc(elder(), 'hymnTiming/15'), { ...t, note: 'x' }));
    await assertFails(deleteDoc(doc(elder(), 'hymnTiming/12')));
  });

  it('shows members only published announcements', async () => {
    await seed('announcements/a1', { status: 'published', title: 'Camp meeting' });
    await seed('announcements/a2', { status: 'draft', title: 'Draft' });
    await assertSucceeds(getDoc(doc(member(), 'announcements/a1')));
    await assertFails(getDoc(doc(member(), 'announcements/a2')));
    await assertSucceeds(getDoc(doc(elder(), 'announcements/a2')));
    await assertFails(setDoc(doc(usher(), 'announcements/a3'), { status: 'published' }));
  });

  it('shows service notes to members, leaders-only notes to leaders; Elders keep them', async () => {
    await seed('serviceNotes/2026-12-12~sabbath-service', { sermonTitle: 'Grace', leadersOnly: false });
    await seed('serviceNotes/2026-12-12~board', { sermonTitle: 'Budget', leadersOnly: true });
    await assertSucceeds(getDoc(doc(member(), 'serviceNotes/2026-12-12~sabbath-service')));
    await assertFails(getDoc(doc(member(), 'serviceNotes/2026-12-12~board')));
    await assertSucceeds(getDoc(doc(usher(), 'serviceNotes/2026-12-12~board')));
    await assertFails(setDoc(doc(usher(), 'serviceNotes/2026-12-19~sabbath-service'), { sermonTitle: 'x' }));
    await assertSucceeds(setDoc(doc(elder(), 'serviceNotes/2026-12-19~sabbath-service'), { sermonTitle: 'x' }));
    await assertSucceeds(getDoc(doc(member(), 'events/ev1')));
    await assertFails(setDoc(doc(usher(), 'events/ev1'), { title: 'x' }));
    await assertSucceeds(getDoc(doc(member(), 'roster/ROS-1')));
    await assertFails(setDoc(doc(elder(), 'roster/ROS-1'), { personId: 'p-ann' }));
  });

  it('lets only Admins change settings', async () => {
    await assertSucceeds(getDoc(doc(member(), 'config/app')));
    await assertFails(setDoc(doc(elder(), 'config/app'), { sabbathFreeze: false }));
    await assertSucceeds(setDoc(doc(admin(), 'config/app'), { sabbathFreeze: false }));
    // The meetings and finance lists cannot be emptied.
    await assertSucceeds(setDoc(doc(admin(), 'config/meetings'), { meetings: [{ name: 'Sabbath Service' }] }));
    await assertFails(setDoc(doc(admin(), 'config/meetings'), { meetings: [] }));
    await assertFails(setDoc(doc(admin(), 'config/finance'), { funds: 'Tithes' }));
  });

  it('denies collections that have no rules yet', async () => {
    await assertFails(getDoc(doc(admin(), 'expenses/e1')));
    await assertFails(setDoc(doc(admin(), 'expenses/e1'), { amount: 1 }));
  });
});

describe('files kept with records', () => {
  const file = (uid: string, path: string, extra: Record<string, unknown> = {}) => ({
    path,
    name: 'invoice.jpg',
    contentType: 'image/jpeg',
    size: 120_000,
    label: 'Invoice / quotation',
    by: uid,
    at: serverTimestamp(),
    ...meta(),
    ...extra,
  });

  it('lets the requester and the Treasury add invoices to an expense request', async () => {
    await seed('expenseRequests/REQ-2026-PHOTO', { requestedBy: 'u-usher', status: 'submitted', amount: 100 });
    const f = 'expenseRequests/REQ-2026-PHOTO/files';
    await assertSucceeds(setDoc(doc(usher(), `${f}/a`), file('u-usher', 'expenses/REQ-2026-PHOTO/a-invoice.jpg')));
    await assertSucceeds(
      setDoc(
        doc(treasurer(), `${f}/b`),
        file('u-tr1', 'expenses/REQ-2026-PHOTO/b-paid.pdf', { contentType: 'application/pdf' }),
      ),
    );
    await assertSucceeds(getDoc(doc(elder(), `${f}/a`)));
    await assertFails(getDoc(doc(care(), `${f}/a`)));
    await assertFails(setDoc(doc(care(), `${f}/c`), file('u-care', 'expenses/REQ-2026-PHOTO/c.jpg')));
    // The file must be stored under this request, and be a picture or PDF.
    await assertFails(setDoc(doc(usher(), `${f}/d`), file('u-usher', 'expenses/REQ-OTHER/d.jpg')));
    await assertFails(
      setDoc(
        doc(usher(), `${f}/e`),
        file('u-usher', 'expenses/REQ-2026-PHOTO/e.exe', { contentType: 'application/x' }),
      ),
    );
    await assertFails(deleteDoc(doc(usher(), `${f}/a`)));
  });

  it('lets Deacons keep photos of assets', async () => {
    const deacon = () => db('u-dea', { roles: ['member', 'deacon'], personId: 'p-dea' });
    const f = 'assets/AST-ABCDE/photos';
    await assertSucceeds(setDoc(doc(deacon(), `${f}/a`), file('u-dea', 'assets/AST-ABCDE/a-chairs.jpg')));
    await assertSucceeds(getDoc(doc(elder(), `${f}/a`)));
    await assertFails(getDoc(doc(member(), `${f}/a`)));
    await assertFails(setDoc(doc(elder(), `${f}/b`), file('u-elder', 'assets/AST-ABCDE/b.jpg')));
    await assertFails(
      setDoc(doc(deacon(), `${f}/c`), file('u-dea', 'assets/AST-ABCDE/c.pdf', { contentType: 'application/pdf' })),
    );
    await assertSucceeds(deleteDoc(doc(deacon(), `${f}/a`)));
  });
});

describe('duty rota', () => {
  it('lets everyone see who is on duty; Elders keep it', async () => {
    const rota = (uid: string, extra: Record<string, unknown> = {}) => ({
      date: '2026-12-19',
      meeting: 'Sabbath Service',
      duties: { Preacher: 'Apostle Phiri', Ushers: 'Uma, Joe' },
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'duties/2026-12-19~sabbath-service'), rota('u-elder')));
    await assertSucceeds(getDoc(doc(member(), 'duties/2026-12-19~sabbath-service')));
    await assertFails(setDoc(doc(usher(), 'duties/2026-12-19~sabbath-service'), rota('u-usher')));
    await assertFails(setDoc(doc(elder(), 'duties/2026-12-20~sabbath-service'), rota('u-elder')));
    await assertFails(setDoc(doc(elder(), 'duties/not-a-service'), rota('u-elder')));
  });
});

describe('error log', () => {
  it('takes reports from anyone signed in; only Admins read them', async () => {
    const report = (uid: string, extra: Record<string, unknown> = {}) => ({
      message: 'TypeError: x is undefined',
      stack: 'at f (app.js:1)',
      where: '#home',
      device: 'Android Chrome',
      by: uid,
      at: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(member(), 'errorLog/e1'), report('u-ann')));
    await assertFails(setDoc(doc(member(), 'errorLog/e2'), report('u-other')));
    await assertFails(setDoc(doc(member(), 'errorLog/e3'), report('u-ann', { email: 'x@y.z' })));
    await assertFails(getDoc(doc(elder(), 'errorLog/e1')));
    await assertSucceeds(getDoc(doc(admin(), 'errorLog/e1')));
    await assertFails(updateDoc(doc(admin(), 'errorLog/e1'), { message: 'x' }));
    await assertSucceeds(deleteDoc(doc(admin(), 'errorLog/e1')));
  });
});

describe('push tokens', () => {
  it('lets each account register its own phone, with its real roles', async () => {
    const t = (uid: string, roles: string[]) => ({ uid, roles, platform: 'web', at: serverTimestamp() });
    await assertSucceeds(setDoc(doc(member(), 'pushTokens/tok1'), t('u-ann', ['member'])));
    await assertFails(setDoc(doc(member(), 'pushTokens/tok2'), t('u-ann', ['member', 'elder'])));
    await assertFails(setDoc(doc(member(), 'pushTokens/tok3'), t('u-other', ['member'])));
    await assertFails(getDoc(doc(member(), 'pushTokens/tok1')));
    await assertFails(deleteDoc(doc(usher(), 'pushTokens/tok1')));
    await assertSucceeds(deleteDoc(doc(member(), 'pushTokens/tok1')));
  });
});

describe('family tree links', () => {
  it('lets ushers record fathers, mothers and spouses, never oneself', async () => {
    await seed('people/ft-1', { name: 'Peter Banda', kind: 'member', familyId: null });
    const edit = (extra: Record<string, unknown>) =>
      updateDoc(doc(usher(), 'people/ft-1'), {
        ...extra,
        updatedBy: 'u-usher',
        updatedAt: serverTimestamp(),
        ...meta(),
      });
    await assertSucceeds(edit({ fatherId: 'ft-0', spouseIds: ['ft-2'] }));
    await assertFails(edit({ fatherId: 'ft-1' }));
    await assertFails(edit({ spouseIds: ['ft-1'] }));
    await assertFails(edit({ spouseIds: 'ft-2' }));
    await assertSucceeds(edit({ status: 'relative' }));
  });
});

describe('planner', () => {
  it('gives each person on a plan’s team the rights of their role, and shows each part to whom it should', async () => {
    const mod = () => db('u-mod', { roles: ['member'], personId: 'p-mod' });
    const sparky = () => db('u-sparky', { roles: ['member'], personId: 'p-sparky' });
    const plan = (uid: string, extra: Record<string, unknown> = {}) => ({
      title: 'Crossover Night Service',
      date: '2026-12-31',
      startTime: '20:00',
      endTime: '00:30',
      location: null,
      description: null,
      team: null,
      status: 'planning',
      open: false,
      show: { programme: 'everyone', tasks: 'team', budget: 'team' },
      members: {
        'p-usher': { name: 'Uma', role: 'Project lead', rights: ['lead'] },
        'p-mod': { name: 'Mo', role: 'Moderator', rights: ['programme'] },
        'p-sparky': { name: 'Sam', role: 'Electrician', rights: [] },
      },
      memberIds: ['p-usher', 'p-mod', 'p-sparky'],
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertFails(setDoc(doc(usher(), 'plans/x1'), plan('u-usher')));
    await assertSucceeds(setDoc(doc(elder(), 'plans/p1'), plan('u-elder')));
    // The team sees it; others only once it is open to the church.
    await assertSucceeds(getDoc(doc(sparky(), 'plans/p1')));
    await assertFails(getDoc(doc(member(), 'plans/p1')));
    await assertFails(getDoc(doc(care(), 'plans/p1')));

    // A funded project: its kind and fund; the kind cannot be changed afterwards.
    await assertSucceeds(
      setDoc(
        doc(elder(), 'plans/proj1'),
        plan('u-elder', { kind: 'project', fund: 'Building Fund', startTime: null, endTime: null }),
      ),
    );
    await assertFails(setDoc(doc(elder(), 'plans/bad1'), plan('u-elder', { kind: 'festival' })));
    const upd = { updatedBy: 'u-elder', updatedAt: serverTimestamp(), ...meta() };
    await assertSucceeds(updateDoc(doc(elder(), 'plans/proj1'), { fund: 'Special Projects', ...upd }));
    // The summary is the server's: no phone writes it, not even an Elder.
    await assertFails(updateDoc(doc(elder(), 'plans/proj1'), { summary: { pct: 100 }, ...upd }));
    await assertFails(setDoc(doc(elder(), 'plans/bad2'), plan('u-elder', { summary: { pct: 100 } })));
    await assertFails(updateDoc(doc(elder(), 'plans/proj1'), { kind: 'event', ...upd }));

    const task = {
      title: 'Generator',
      whoIds: ['p-sparky'],
      whoOthers: [],
      who: 'Sam',
      due: '2026-12-26',
      done: false,
      ...meta(),
    };
    await assertFails(setDoc(doc(mod(), 'plans/p1/tasks/t1'), task));
    await assertSucceeds(setDoc(doc(usher(), 'plans/p1/tasks/t1'), task));
    // The electrician ticks off their own task.
    await assertSucceeds(
      setDoc(doc(sparky(), 'plans/p1/tasks/t1'), { ...task, done: true, doneBy: 'Sam', doneAt: '2026-12-20' }),
    );
    // …but as someone named on the card, fills in its details (not its money).
    await assertSucceeds(
      setDoc(
        doc(sparky(), 'plans/p1/tasks/t1'),
        { type: 'hire', d: { useDay: '2026-12-31' }, ...meta() },
        { merge: true },
      ),
    );
    await assertFails(setDoc(doc(sparky(), 'plans/p1/tasks/t1'), { spent: 500, ...meta() }, { merge: true }));
    // (Put back as it was, by the keeper of the tasks.)
    await assertSucceeds(
      setDoc(doc(usher(), 'plans/p1/tasks/t1'), { ...task, done: true, doneBy: 'Sam', doneAt: '2026-12-20' }),
    );
    // The moderator ticks programme items in the tree (done, ready, notes), and nothing else.
    await assertSucceeds(setDoc(doc(usher(), 'plans/p1/tasks/m1'), { ...task, title: 'Opening prayer', whoIds: [] }));
    await assertSucceeds(
      setDoc(doc(mod(), 'plans/p1/tasks/m1'), { confirmed: true, notes: 'On stage', ...meta() }, { merge: true }),
    );
    await assertFails(setDoc(doc(mod(), 'plans/p1/tasks/m1'), { budget: 50, ...meta() }, { merge: true }));
    await assertFails(setDoc(doc(mod(), 'plans/p1/tasks/m1'), { title: 'Renamed', ...meta() }, { merge: true }));
    // Cards: a type, its details, the people on it; the keepers of the tasks write them, the
    // moderator records the night (a note, a start) and confirmations, and the type is checked.
    const card = {
      ...task,
      title: 'Genset',
      whoIds: [],
      type: 'hire',
      d: { hireAmt: 900, useDay: '2026-12-31', supplier: 'Kansanshi Hire' },
      people: [{ id: 'x1', personId: null, name: 'Br. Tembo', confirmed: '', needsT: false, tAmt: null }],
      started: false,
      budget: 900,
    };
    await assertSucceeds(setDoc(doc(usher(), 'plans/p1/tasks/c1'), card));
    await assertFails(setDoc(doc(usher(), 'plans/p1/tasks/c2'), { ...card, type: 'party' }));
    await assertFails(setDoc(doc(usher(), 'plans/p1/tasks/c2'), { ...card, d: 'hire' }));
    await assertSucceeds(
      setDoc(
        doc(mod(), 'plans/p1/tasks/m1'),
        { d: { runNote: 'Began late', startedAt: 1 }, started: true, ...meta() },
        { merge: true },
      ),
    );
    await assertFails(setDoc(doc(mod(), 'plans/p1/tasks/c1'), { type: 'general', ...meta() }, { merge: true }));
    // A card's team: the keeper of the tasks sets it, and tells the cards who may change them.
    await assertSucceeds(
      setDoc(
        doc(usher(), 'plans/p1/tasks/c1'),
        {
          team: { leadId: null, members: [{ personId: 'p-mod', name: 'Mo', see: 'all', edit: 'all', money: true }] },
          editIds: ['p-mod'],
          ...meta(),
        },
        { merge: true },
      ),
    );
    // Its full editor changes the card (its cost too) and adds a card inside it…
    await assertSucceeds(
      setDoc(doc(mod(), 'plans/p1/tasks/c1'), { d: { hireAmt: 950 }, budget: 950, ...meta() }, { merge: true }),
    );
    await assertSucceeds(
      setDoc(doc(mod(), 'plans/p1/tasks/c1a'), { ...card, title: 'Fuel', parentId: 'c1', editIds: ['p-mod'] }),
    );
    // …but not the team itself, nor a card elsewhere; and the one on the card cannot make themselves an editor.
    await assertFails(
      setDoc(doc(mod(), 'plans/p1/tasks/c1'), { editIds: ['p-mod', 'p-sparky'], ...meta() }, { merge: true }),
    );
    await assertFails(setDoc(doc(mod(), 'plans/p1/tasks/c9'), { ...card, title: 'Elsewhere' }));
    await assertFails(
      setDoc(doc(sparky(), 'plans/p1/tasks/t1'), { editIds: ['p-sparky'], ...meta() }, { merge: true }),
    );
    // WBS leaf procurement: assigned member prices & quotes; Elders approve only once quoted; assigned marks bought.
    await assertSucceeds(
      setDoc(doc(sparky(), 'plans/p1/tasks/t1'), {
        ...task,
        done: true,
        doneBy: 'Sam',
        doneAt: '2026-12-20',
        budget: 1800,
        quote: 'Kansanshi Hire',
        hired: true,
        status: 'proposed',
        decidedBy: null,
      }),
    );
    await assertFails(
      setDoc(doc(sparky(), 'plans/p1/tasks/t1'), {
        ...task,
        done: true,
        doneBy: 'Sam',
        doneAt: '2026-12-20',
        budget: 1800,
        quote: 'Kansanshi Hire',
        status: 'approved',
      }),
    );
    await assertFails(
      setDoc(doc(elder(), 'plans/p1/tasks/t1'), {
        ...task,
        done: true,
        doneBy: 'Sam',
        doneAt: '2026-12-20',
        budget: 0,
        quote: 'Kansanshi Hire',
        status: 'approved',
        decidedBy: 'Elder',
      }),
    );
    await assertSucceeds(
      setDoc(doc(elder(), 'plans/p1/tasks/t1'), {
        ...task,
        done: true,
        doneBy: 'Sam',
        doneAt: '2026-12-20',
        budget: 1800,
        quote: 'Kansanshi Hire',
        hired: true,
        status: 'approved',
        decidedBy: 'Elder',
      }),
    );
    await assertSucceeds(
      setDoc(doc(sparky(), 'plans/p1/tasks/t1'), {
        ...task,
        done: true,
        doneBy: 'Sam',
        doneAt: '2026-12-20',
        budget: 1800,
        quote: 'Kansanshi Hire',
        hired: true,
        status: 'bought',
        decidedBy: 'Elder',
        spent: 1750,
      }),
    );

    // Marking an approved item bought, as the app sends it (only the fields that change).
    await seed('plans/p1/tasks/zz', {
      title: 'Fuel',
      whoIds: ['p-sparky'],
      whoOthers: [],
      who: 'Sam',
      due: null,
      done: false,
      parentId: 'x',
      order: 10,
      budget: 600,
      time: null,
      confirmed: false,
      role: null,
      notes: null,
      quote: null,
      status: 'approved',
      decidedBy: 'Pat',
      spent: null,
      requestId: null,
      hired: false,
      ...meta(),
    });
    await assertSucceeds(
      updateDoc(doc(sparky(), 'plans/p1/tasks/zz'), {
        status: 'bought',
        spent: 580,
        done: true,
        doneBy: 'Sam Sparky',
        doneAt: '2026-12-20',
        doneTime: '05:10',
        ...meta(),
      }),
    );
    // The lead (who keeps the tasks) may correct an approved item's details, but not its price or quote.
    const approvedItem = {
      ...task,
      done: true,
      doneBy: 'Sam',
      doneAt: '2026-12-20',
      budget: 1800,
      quote: 'Kansanshi Hire',
      hired: true,
      status: 'approved',
      decidedBy: 'Elder',
    };
    await seed('plans/p1/tasks/t2', approvedItem);
    await assertSucceeds(
      setDoc(doc(usher(), 'plans/p1/tasks/t2'), { ...approvedItem, title: 'Genset hire (20 kVA)', ...meta() }),
    );
    await assertFails(setDoc(doc(usher(), 'plans/p1/tasks/t2'), { ...approvedItem, budget: 2500, ...meta() }));
    await assertSucceeds(
      setDoc(doc(usher(), 'plans/p1/tasks/t2'), {
        ...approvedItem,
        budget: 2500,
        status: 'proposed',
        decidedBy: null,
        ...meta(),
      }),
    );

    // Opened to the church: its cards stay with the team unless they are shown too.
    await assertFails(
      updateDoc(doc(mod(), 'plans/p1'), { open: true, updatedBy: 'u-mod', updatedAt: serverTimestamp(), ...meta() }),
    );
    await assertSucceeds(
      updateDoc(doc(usher(), 'plans/p1'), {
        open: true,
        updatedBy: 'u-usher',
        updatedAt: serverTimestamp(),
        ...meta(),
      }),
    );
    await assertSucceeds(getDoc(doc(member(), 'plans/p1')));
    await assertFails(getDoc(doc(member(), 'plans/p1/tasks/t1')));
    await assertFails(deleteDoc(doc(usher(), 'plans/p1')));

    await assertSucceeds(deleteDoc(doc(elder(), 'plans/p1')));
  });
});

describe("Elders' workspace", () => {
  it('keeps sermons among the Elders; private ones for their writer', async () => {
    const elder2 = () => db('u-elder2', { roles: ['member', 'elder'], personId: 'p-elder2' });
    const wd = (uid: string, extra: Record<string, unknown> = {}) => ({
      title: 'Walking in the Spirit',
      kind: 'sermon',
      content: '<h1>Walking in the Spirit</h1>',
      text: 'Walking in the Spirit',
      words: 4,
      private: false,
      ownerId: uid,
      ownerName: 'Eli',
      updatedByName: 'Eli',
      updatedBy: uid,
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(elder(), 'workDocs/w1'), wd('u-elder')));
    await assertSucceeds(getDoc(doc(elder2(), 'workDocs/w1')));
    await assertFails(getDoc(doc(usher(), 'workDocs/w1')));
    await assertSucceeds(setDoc(doc(elder2(), 'workDocs/w1'), wd('u-elder', { updatedBy: 'u-elder2', text: 'More' })));
    // Only the writer makes it private, and nobody takes it over.
    await assertFails(setDoc(doc(elder2(), 'workDocs/w1'), wd('u-elder', { updatedBy: 'u-elder2', private: true })));
    await assertFails(setDoc(doc(elder2(), 'workDocs/w1'), wd('u-elder2')));
    await assertSucceeds(setDoc(doc(elder(), 'workDocs/w2'), wd('u-elder', { private: true })));
    await assertFails(getDoc(doc(elder2(), 'workDocs/w2')));
    await assertSucceeds(
      setDoc(doc(elder2(), 'workDocs/w1/versions/v1'), {
        title: 'x',
        content: '<p>x</p>',
        words: 1,
        by: 'u-elder2',
        byName: null,
        at: serverTimestamp(),
        ...meta(),
      }),
    );
    await assertFails(deleteDoc(doc(elder2(), 'workDocs/w1/versions/v1')));
    await assertFails(deleteDoc(doc(elder2(), 'workDocs/w1')));
    await assertSucceeds(deleteDoc(doc(elder(), 'workDocs/w1')));
  });

  it('gives everyone their own writing, shared with the Elders when they choose, for publishing', async () => {
    const mine = (extra: Record<string, unknown> = {}) => ({
      title: 'Rest in Him',
      kind: 'devotional',
      content: '<p>Come unto me</p>',
      text: 'Come unto me',
      words: 3,
      private: true,
      ownerId: 'u-ann',
      ownerName: 'Ann',
      updatedByName: 'Ann',
      published: [],
      updatedBy: 'u-ann',
      updatedAt: serverTimestamp(),
      ...meta(),
      ...extra,
    });
    await assertSucceeds(setDoc(doc(member(), 'workDocs/m1'), mine()));
    await assertFails(getDoc(doc(elder(), 'workDocs/m1')));
    await assertFails(getDoc(doc(usher(), 'workDocs/m1')));
    await assertSucceeds(setDoc(doc(member(), 'workDocs/m1'), mine({ private: false })));
    await assertSucceeds(getDoc(doc(elder(), 'workDocs/m1')));
    await assertFails(getDoc(doc(usher(), 'workDocs/m1')));
    // The Elders publish it as a devotion, with its formatting and the writer's name.
    await assertSucceeds(
      setDoc(doc(elder(), 'devotions/2026-12-20'), {
        date: '2026-12-20',
        scripture: 'Matthew 11:28',
        title: 'Rest in Him',
        body: 'Come unto me',
        prayer: null,
        html: '<p>Come unto me</p>',
        author: 'Ann',
        sourceDoc: 'm1',
        updatedBy: 'u-elder',
        updatedAt: serverTimestamp(),
        ...meta(),
      }),
    );
    await assertSucceeds(
      setDoc(
        doc(elder(), 'workDocs/m1'),
        mine({ private: false, published: [{ to: 'devotion', key: '2026-12-20' }], updatedBy: 'u-elder' }),
      ),
    );
    await assertFails(deleteDoc(doc(elder(), 'workDocs/m1')));
    await assertSucceeds(deleteDoc(doc(member(), 'workDocs/m1')));
  });
});

describe('Treasury-funded projects', () => {
  const lead = () => db('u-lead', { roles: ['member'], personId: 'p-lead' });
  const helper = () => db('u-help', { roles: ['member'], personId: 'p-help' });
  const project = (uid: string, extra: Record<string, unknown> = {}) => ({
    kind: 'project',
    fund: 'Building Fund',
    title: 'Church roof',
    date: '2027-06-30',
    startTime: null,
    endTime: null,
    location: null,
    description: null,
    team: null,
    status: 'planning',
    open: false,
    show: {},
    members: {
      'p-lead': { name: 'Lee', role: 'Project lead', rights: ['lead'] },
      'p-help': { name: 'Hal', role: 'Helper', rights: [] },
    },
    memberIds: ['p-lead', 'p-help'],
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...meta(),
    ...extra,
  });

  it('lets a Treasurer start and see projects, never event plans', async () => {
    await assertSucceeds(setDoc(doc(treasurer(), 'plans/roof'), project('u-tr1')));
    await assertFails(setDoc(doc(treasurer(), 'plans/party'), project('u-tr1', { kind: 'event' })));
    // A project may wait for its target date; an event may not.
    await assertSucceeds(setDoc(doc(treasurer(), 'plans/paint'), project('u-tr1', { date: null })));
    await assertFails(setDoc(doc(elder(), 'plans/nodate'), project('u-elder', { kind: 'event', date: null })));
    const noKind = project('u-tr1') as Record<string, unknown>;
    delete noKind.kind;
    await assertFails(setDoc(doc(treasurer(), 'plans/noKind'), noKind));
    await seed('plans/night', { ...project('u-elder', { kind: 'event' }), createdAt: Timestamp.now() });
    await assertSucceeds(getDoc(doc(treasurer(), 'plans/roof')));
    await assertFails(getDoc(doc(treasurer(), 'plans/night')));
    await assertSucceeds(getDocs(query(collection(treasurer(), 'plans'), where('kind', '==', 'project'))));
    await assertFails(getDocs(collection(treasurer(), 'plans')));
    // A project's cards (its purchases live there), but never an event plan's.
    await seed('plans/roof/tasks/t1', { title: 'Quotes', done: false });
    await assertSucceeds(getDoc(doc(treasurer(), 'plans/roof/tasks/t1')));
    await seed('plans/night/tasks/t1', { title: 'Food', done: false });
    await assertFails(getDoc(doc(treasurer(), 'plans/night/tasks/t1')));
  });

  it('a receipt names a project, set once; nobody writes allocations or totals', async () => {
    await seed('plans/roof', { ...project('u-elder'), createdAt: Timestamp.now() });
    await seed('plans/night', { ...project('u-elder', { kind: 'event' }), createdAt: Timestamp.now() });
    const tr = treasurer();
    await assertSucceeds(
      setDoc(doc(tr, 'contributions/R2026-PRJ01'), contribution('u-tr1', 'R2026-PRJ01', { planId: 'roof' })),
    );
    await assertFails(
      setDoc(doc(tr, 'contributions/R2026-PRJ02'), contribution('u-tr1', 'R2026-PRJ02', { planId: 'night' })),
    );
    await assertFails(
      setDoc(doc(tr, 'contributions/R2026-PRJ03'), contribution('u-tr1', 'R2026-PRJ03', { planId: 'nowhere' })),
    );
    // The second Treasurer approves; the project cannot be changed then.
    await seed('contributions/R2026-PRJ04', { ...contribution('u-tr1', 'R2026-PRJ04'), createdAt: Timestamp.now() });
    await assertFails(
      updateDoc(doc(treasurer2(), 'contributions/R2026-PRJ04'), {
        status: 'approved',
        reviewedBy: 'u-tr2',
        reviewedAt: serverTimestamp(),
        planId: 'roof',
      }),
    );
    for (const who of [tr, elder(), lead(), admin()]) {
      await assertFails(setDoc(doc(who, 'plans/roof/allocations/R2026-PRJ01'), { amount: 1 }));
      await assertFails(setDoc(doc(who, 'plans/roof/money/totals'), { confirmed: 1e6 }));
    }
  });

  it('shows gifts receipt by receipt to the Treasury, Elders and the lead; totals to the budget’s readers', async () => {
    await seed('plans/roof', { ...project('u-elder'), createdAt: Timestamp.now() });
    await seed('plans/roof/allocations/R2026-PRJ01', { amount: 500, status: 'confirmed' });
    await seed('plans/roof/money/totals', { confirmed: 500 });
    for (const who of [treasurer(), elder(), lead()])
      await assertSucceeds(getDoc(doc(who, 'plans/roof/allocations/R2026-PRJ01')));
    await assertFails(getDoc(doc(helper(), 'plans/roof/allocations/R2026-PRJ01')));
    await assertFails(getDoc(doc(member(), 'plans/roof/allocations/R2026-PRJ01')));
    // The helper sees the budget (team), so the totals; someone off the team does not.
    await assertSucceeds(getDoc(doc(helper(), 'plans/roof/money/totals')));
    await assertSucceeds(getDoc(doc(treasurer(), 'plans/roof/money/totals')));
    await assertFails(getDoc(doc(member(), 'plans/roof/money/totals')));
  });

  it('lets the project’s lead ask the Treasury for a card, a member only as part of a plan', async () => {
    await seed('plans/roof', { ...project('u-elder'), createdAt: Timestamp.now() });
    await seed('plans/roof/tasks/ok', { title: 'Iron sheets', budget: 1000, done: false, whoIds: [] });
    const ask = (uid: string, line: string, amount: number, lineAmount: number) => ({
      purpose: 'Church roof: Iron sheets',
      amount,
      neededBy: null,
      department: 'Planner',
      fund: null,
      requesterName: 'Lee',
      date: '2026-12-16',
      planId: 'roof',
      budgetLineId: line,
      lineAmount,
      fromTask: true,
      ...routeOf(amount),
      status: 'submitted',
      requestedBy: uid,
      createdAt: serverTimestamp(),
      ...meta(),
    });
    // An ordinary member who leads the project may ask, within what is owed.
    await assertSucceeds(setDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ01'), ask('u-lead', 'ok', 600, 1000)));
    await assertSucceeds(setDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ02'), ask('u-lead', 'ok', 1000, 1000)));
    await assertFails(setDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ03'), ask('u-lead', 'ok', 1001, 1000)));
    await assertFails(setDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ06'), ask('u-lead', 'gone', 100, 200)));
    // On the team, but not on the card and with no role: no.
    await assertFails(setDoc(doc(helper(), 'expenseRequests/REQ-2026-PRJ07'), ask('u-help', 'ok', 100, 1000)));
    // A plain member still cannot ask outside a plan.
    const plain = { ...ask('u-lead', 'ok', 100, 1000) } as Record<string, unknown>;
    delete plain.planId;
    delete plain.budgetLineId;
    delete plain.lineAmount;
    delete plain.fromTask;
    await assertFails(setDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ08'), plain));
    // They read their own request and its files.
    await assertSucceeds(getDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ01')));
    await assertFails(getDoc(doc(helper(), 'expenseRequests/REQ-2026-PRJ01')));
    await seed('expenseRequests/REQ-2026-PRJ01/files/f1', { name: 'quote.pdf' });
    await assertSucceeds(getDoc(doc(lead(), 'expenseRequests/REQ-2026-PRJ01/files/f1')));
  });

  it('lets a card be asked for, by the budget’s keeper or the person on it', async () => {
    await seed('plans/roof', { ...project('u-elder'), createdAt: Timestamp.now() });
    const item = (extra: Record<string, unknown>) => ({
      title: 'Iron sheets',
      whoIds: ['p-help'],
      done: false,
      ...extra,
    });
    await seed('plans/roof/tasks/sheets', item({ budget: 1000, status: 'approved' }));
    await seed('plans/roof/tasks/nails', item({ budget: 200, status: 'proposed' }));
    await seed('plans/roof/tasks/paint', item({ budget: 300, status: 'approved', whoIds: ['p-lead'] }));
    const ask = (uid: string, line: string, amount: number, lineAmount: number, fromTask = true) => ({
      purpose: 'Church roof: Iron sheets',
      amount,
      neededBy: null,
      department: 'Planner',
      fund: null,
      requesterName: 'Hal',
      date: '2026-12-16',
      planId: 'roof',
      budgetLineId: line,
      lineAmount,
      ...(fromTask ? { fromTask: true } : {}),
      ...routeOf(amount),
      status: 'submitted',
      requestedBy: uid,
      createdAt: serverTimestamp(),
      ...meta(),
    });
    // The helper on the card asks, within what is owed on it (the request then goes to the
    // approvers, so the price needs no approval first); not for someone else's card.
    await assertSucceeds(setDoc(doc(helper(), 'expenseRequests/REQ-2026-TSK01'), ask('u-help', 'sheets', 900, 1000)));
    await assertFails(setDoc(doc(helper(), 'expenseRequests/REQ-2026-TSK02'), ask('u-help', 'sheets', 1100, 1000)));
    await assertSucceeds(setDoc(doc(helper(), 'expenseRequests/REQ-2026-TSK03'), ask('u-help', 'nails', 100, 200)));
    await assertFails(setDoc(doc(helper(), 'expenseRequests/REQ-2026-TSK04'), ask('u-help', 'paint', 100, 300)));
    // Without fromTask it is looked for among the old budget lines, where there is none.
    await assertFails(
      setDoc(doc(helper(), 'expenseRequests/REQ-2026-TSK05'), ask('u-help', 'sheets', 900, 1000, false)),
    );
    // The lead keeps the budget: any card.
    await assertSucceeds(setDoc(doc(lead(), 'expenseRequests/REQ-2026-TSK06'), ask('u-lead', 'paint', 300, 300)));
    // The helper notes the request on the item, and adds the quote's photo to it.
    await assertSucceeds(
      setDoc(doc(helper(), 'plans/roof/tasks/sheets'), { requestId: 'REQ-2026-TSK01', ...meta() }, { merge: true }),
    );
    const file = (uid: string, path: string) => ({
      path,
      name: 'quote.jpg',
      contentType: 'image/jpeg',
      size: 50_000,
      label: 'Quotation',
      by: uid,
      at: serverTimestamp(),
      ...meta(),
    });
    await assertSucceeds(
      setDoc(doc(helper(), 'plans/roof/tasks/sheets/files/f1'), file('u-help', 'plans/roof/sheets/f1-quote.jpg')),
    );
    await assertFails(
      setDoc(doc(helper(), 'plans/roof/tasks/paint/files/f2'), file('u-help', 'plans/roof/paint/f2-quote.jpg')),
    );
    await assertFails(
      setDoc(doc(helper(), 'plans/roof/tasks/sheets/files/f3'), file('u-help', 'plans/roof/other/f3-quote.jpg')),
    );
    await assertSucceeds(getDoc(doc(helper(), 'plans/roof/tasks/sheets/files/f1')));
  });
});

describe('activities for Check-In', () => {
  const act = (uid: string, extra: Record<string, unknown> = {}) => ({
    name: 'Brick piling',
    slug: 'brick-piling',
    date: '2026-12-13',
    startTime: '09:00',
    endTime: '16:00',
    planId: null,
    by: uid,
    at: serverTimestamp(),
    ...meta(),
    ...extra,
  });
  it('lets ushers add one for a day, and the Planner keep its own', async () => {
    await assertSucceeds(setDoc(doc(usher(), 'activities/2026-12-13~brick-piling'), act('u-usher')));
    await assertFails(
      setDoc(doc(member(), 'activities/2026-12-14~brick-piling'), act('u-ann', { date: '2026-12-14' })),
    );
    await assertFails(setDoc(doc(usher(), 'activities/2026-12-13~other'), act('u-usher')));
    await assertFails(
      setDoc(doc(usher(), 'activities/2026-12-13~plan-x'), act('u-usher', { slug: 'plan-x', name: 'Sneaky' })),
    );
    await assertSucceeds(getDoc(doc(member(), 'activities/2026-12-13~brick-piling')));
    await assertFails(deleteDoc(doc(usher(), 'activities/2026-12-13~brick-piling')));

    await seed('plans/pl1', {
      kind: 'event',
      title: 'Overnight',
      date: '2026-12-31',
      status: 'planning',
      members: { 'p-usher': { name: 'Uma', role: 'Usher', rights: [] } },
      memberIds: ['p-usher'],
    });
    const planAct = (uid: string) =>
      act(uid, {
        name: 'Overnight',
        slug: 'plan-pl1',
        date: '2026-12-31',
        startTime: '19:00',
        endTime: '05:00',
        planId: 'pl1',
      });
    await assertSucceeds(setDoc(doc(elder(), 'activities/plan-pl1'), planAct('u-elder')));
    // On the team without the details right (an usher too): no.
    await assertFails(setDoc(doc(usher(), 'activities/plan-pl1'), planAct('u-usher')));
    await assertFails(setDoc(doc(elder(), 'activities/plan-other'), planAct('u-elder')));
  });
});
