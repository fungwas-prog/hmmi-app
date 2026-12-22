/**
 * Confirming money received, on the emulators: Elders and the witnesses named on a
 * collection, without the giver; never what one recorded. Run with: npm run test:functions
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { ToConfirm } from '../../shared/finance';

const PROJECT = 'demo-hmmi';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];

async function phone(name: string) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' }, `cf-${name}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const fake = JSON.stringify({ sub: `cf-${name}`, email: `cf-${name}@example.com`, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return {
    auth,
    uid: auth.currentUser!.uid,
    call: httpsCallable(fns, 'setAccess'),
    list: async () => (await httpsCallable<unknown, { entries: ToConfirm[] }>(fns, 'moneyToConfirm')({})).data.entries,
    confirm: (id: string, amount: number, doubles?: string[]) =>
      httpsCallable(fns, 'confirmMoney')({ id, amount, ...(doubles ? { doubles } : {}) }),
  };
}
type Phone = Awaited<ReturnType<typeof phone>>;
const at: Record<string, Phone> = {};

async function seed(path: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
}
async function read(path: string) {
  let out: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), path))).data();
  });
  return out;
}
const base = { date: '2026-12-19', fund: 'General Offering', currency: 'ZMW', method: 'Cash', status: 'pending' };

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  const roles = { admin: [], tom: ['treasurer'], eli: ['elder'], wes: ['member'], mia: ['member'] };
  for (const n of Object.keys(roles)) {
    await seed(`people/p-${n}`, { name: `${n} Person`, kind: 'member', familyId: null, phone: null });
    at[n] = await phone(n);
  }
  execFileSync('node', ['functions/scripts/grant-admin.mjs', 'cf-admin@example.com', 'p-admin'], {
    env: { ...process.env, GCLOUD_PROJECT: PROJECT },
  });
  await at.admin!.auth.currentUser!.getIdToken(true);
  for (const [n, r] of Object.entries(roles))
    if (r.length) {
      await at.admin!.call({ email: `cf-${n}@example.com`, personId: `p-${n}`, familyId: null, roles: r });
      await at[n]!.auth.currentUser!.getIdToken(true);
    }
  const counted = {
    kind: 'collection',
    countedBy: 'wes Person',
    countedById: 'p-wes',
    verifiedBy: 'X',
    createdBy: at.tom!.uid,
  };
  await seed('contributions/C2026-AAAA2', { ...base, ...counted, amount: 174 });
  await seed('contributions/C2026-AAAA3', { ...base, ...counted, amount: 174 });
  await seed('contributions/C2026-AAAA4', {
    ...base,
    ...counted,
    amount: 60,
    countedById: 'p-tom',
    verifiedById: 'p-eli',
    createdBy: at.eli!.uid,
  });
  await seed('contributions/R2026-AAAA5', {
    ...base,
    kind: 'receipt',
    amount: 500,
    personId: 'p-ann',
    giverName: 'Secret Giver',
    note: 'private',
    reference: 'MM-1',
    createdBy: at.tom!.uid,
  });
}, 60_000);

afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env?.cleanup();
});

describe('confirming money received', () => {
  it('lists what each may confirm, never the giver', async () => {
    const eli = await at.eli!.list();
    expect(eli.map((e) => e.id).sort()).toEqual(['C2026-AAAA2', 'C2026-AAAA3', 'R2026-AAAA5']);
    expect(JSON.stringify(eli)).not.toMatch(/Secret|p-ann|private|MM-1/);
    expect(eli.find((e) => e.id === 'C2026-AAAA2')?.twins).toEqual(['C2026-AAAA3']);
    expect((await at.wes!.list()).map((e) => e.id).sort()).toEqual(['C2026-AAAA2', 'C2026-AAAA3']);
    expect(await at.mia!.list()).toEqual([]);
    expect((await at.tom!.list()).map((e) => e.id)).toEqual(['C2026-AAAA4']);
  });

  it('refuses one’s own entry, someone not named, a receipt for a witness, and another amount', async () => {
    const denied = { code: 'functions/permission-denied' };
    await expect(at.tom!.confirm('C2026-AAAA2', 174)).rejects.toMatchObject(denied);
    await expect(at.eli!.confirm('C2026-AAAA4', 60)).rejects.toMatchObject(denied);
    await expect(at.mia!.confirm('C2026-AAAA2', 174)).rejects.toMatchObject(denied);
    await expect(at.wes!.confirm('R2026-AAAA5', 500)).rejects.toMatchObject(denied);
    await expect(at.wes!.confirm('C2026-AAAA2', 100)).rejects.toMatchObject({ code: 'functions/failed-precondition' });
  });

  it('records who confirmed it and as what, once, and the Treasury counts it', async () => {
    await at.wes!.confirm('C2026-AAAA2', 174);
    expect(await read('contributions/C2026-AAAA2')).toMatchObject({
      status: 'approved',
      reviewedBy: at.wes!.uid,
      reviewedName: 'wes Person',
      reviewedAs: 'witness',
      amount: 174,
    });
    await expect(at.eli!.confirm('C2026-AAAA2', 174)).rejects.toMatchObject({ code: 'functions/failed-precondition' });
    await at.eli!.confirm('R2026-AAAA5', 500);
    expect(await read('contributions/R2026-AAAA5')).toMatchObject({ status: 'approved', reviewedAs: 'elder' });
    expect(await read('treasury/summary')).toMatchObject({ received: 674, unconfirmed: 234 });
  });
});

describe('one amount entered twice', () => {
  const counted = { kind: 'collection', countedBy: 'Ann One', verifiedBy: 'Ben Two' };

  it('is confirmed once: the double is set aside and the service put right', async () => {
    const e = { ...base, ...counted, amount: 80, service: 'Midweek Service', createdBy: at.tom!.uid };
    await seed('contributions/C2026-BBBB2', e);
    await seed('contributions/C2026-BBBB3', e);
    await seed('contributions/C2026-BBBB4', { ...e, amount: 81 });
    const mine = (await at.eli!.list()).find((x) => x.id === 'C2026-BBBB2');
    // 19 December 2026 was a Saturday.
    expect(mine).toMatchObject({ twins: ['C2026-BBBB3'], confirmed: [], serviceFix: 'Sabbath Service' });
    // Only what is truly the same may be set aside, and not by whoever recorded it.
    await expect(at.eli!.confirm('C2026-BBBB2', 80, ['C2026-BBBB4'])).rejects.toMatchObject({
      code: 'functions/failed-precondition',
    });
    await expect(at.tom!.confirm('C2026-BBBB2', 80, ['C2026-BBBB3'])).rejects.toMatchObject({
      code: 'functions/permission-denied',
    });
    await at.eli!.confirm('C2026-BBBB2', 80, ['C2026-BBBB3']);
    expect(await read('contributions/C2026-BBBB2')).toMatchObject({
      status: 'approved',
      service: 'Sabbath Service',
      reviewedAs: 'elder',
    });
    expect(await read('contributions/C2026-BBBB3')).toMatchObject({
      status: 'rejected',
      doubleOf: 'C2026-BBBB2',
      reviewNote: 'Entered twice: the same as C2026-BBBB2',
    });
  });

  it('by two Treasurers: the second entry is the approval of the first', async () => {
    const e = { ...base, ...counted, amount: 90, service: 'Sabbath Service' };
    await seed('contributions/C2026-CCCC2', { ...e, createdBy: at.tom!.uid, tapAt: new Date(1000) });
    await seed('contributions/C2026-CCCC3', {
      ...e,
      createdBy: at.admin!.uid,
      countedBy: 'ben two ',
      verifiedBy: 'Ann One',
      tapAt: new Date(2000),
    });
    // Said to be different money, by the same person, or with other names: left alone.
    const f = { ...e, amount: 91 };
    await seed('contributions/C2026-DDDD2', { ...f, createdBy: at.tom!.uid });
    await seed('contributions/C2026-DDDD3', { ...f, createdBy: at.admin!.uid, separate: true });
    const g = { ...e, amount: 92 };
    await seed('contributions/C2026-EEEE2', { ...g, createdBy: at.tom!.uid });
    await seed('contributions/C2026-EEEE3', { ...g, createdBy: at.tom!.uid });
    const h = { ...e, amount: 93 };
    await seed('contributions/C2026-FFFF2', { ...h, createdBy: at.tom!.uid });
    await seed('contributions/C2026-FFFF3', { ...h, createdBy: at.admin!.uid, countedBy: 'Someone Else' });

    const left = (await at.eli!.list()).map((x) => x.id);
    expect(left).not.toContain('C2026-CCCC2');
    expect(left).toEqual(expect.arrayContaining(['C2026-DDDD2', 'C2026-EEEE2', 'C2026-EEEE3', 'C2026-FFFF2']));
    expect(await read('contributions/C2026-CCCC2')).toMatchObject({
      status: 'approved',
      reviewedBy: at.admin!.uid,
      reviewedName: 'admin Person',
      reviewedAs: 'treasurer',
    });
    expect(await read('contributions/C2026-CCCC3')).toMatchObject({ status: 'rejected', doubleOf: 'C2026-CCCC2' });
  });
});
