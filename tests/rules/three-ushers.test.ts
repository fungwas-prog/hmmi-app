/**
 * Phase 1 gate: three ushers, all offline, check in one service with
 * overlapping and conflicting taps, then reconnect in an order where older
 * taps arrive last. The database must end with exactly the counts that
 * "the latest tap wins" gives, and no change may be lost silently.
 *
 * Runs on the Firestore emulator with the real security rules: npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { disableNetwork, doc, enableNetwork, setDoc, setLogLevel, type Firestore } from 'firebase/firestore';
import { attendanceId, churchDate, serviceId, type AttendanceState } from '../../shared/attendance';
import { SyncEngine } from '../../src/lib/sync/engine';
import { MemoryOutbox } from '../../src/lib/sync/outbox';

let env: RulesTestEnvironment;
const TODAY = churchDate(Date.now());
const SVC = serviceId(TODAY, 'sabbath-service');
const PEOPLE = Array.from({ length: 30 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);

interface Usher {
  name: string;
  db: Firestore;
  sync: SyncEngine;
}

function usher(name: string): Usher {
  const ctx = env.authenticatedContext(`u-${name}`, {
    roles: ['member', 'usher'],
    personId: `p-${name}`,
    familyId: null,
    auth_time: Math.floor(Date.now() / 1000) - 60,
  });
  const compat = ctx.firestore() as unknown as { _delegate: Firestore };
  const db = compat._delegate;
  return {
    name,
    db,
    sync: new SyncEngine({ db, store: new MemoryOutbox(), uid: `u-${name}`, device: `phone-${name}` }),
  };
}

/** What each tap means, for the expected result. */
interface Tap {
  who: string;
  personId: string;
  state: AttendanceState;
  tapAt: number;
}

function mark(u: Usher, personId: string, state: AttendanceState, tapAt: number, taps: Tap[], extra = {}) {
  taps.push({ who: u.name, personId, state, tapAt });
  return u.sync.submit({
    path: `attendance/${attendanceId(SVC, personId)}`,
    data: {
      serviceId: SVC,
      serviceDate: TODAY,
      meeting: 'Sabbath Service',
      personId,
      state,
      reason: state === 'away' ? 'Sick' : null,
      ...extra,
    },
    byFields: ['by'],
    stamp: ['updatedAt'],
    label: `${state} ${personId}`,
    tapAt,
  });
}

beforeAll(async () => {
  setLogLevel('error');
  env = await initializeTestEnvironment({
    projectId: 'demo-hmmi-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const id of PEOPLE)
      await setDoc(doc(ctx.firestore(), `people/${id}`), { name: id, kind: 'member', familyId: null, phone: null });
  });
});

afterAll(async () => {
  await env?.cleanup();
});

describe('three offline ushers on one service', () => {
  it('end with exact counts, the latest tap winning every record, nothing lost', async () => {
    const [a, b, c] = [usher('a'), usher('b'), usher('c')];
    for (const u of [a, b, c]) await disableNetwork(u.db);

    const t0 = Date.now() - 30 * 60_000; // taps over the last half hour
    const taps: Tap[] = [];
    const at = (minutes: number) => t0 + minutes * 60_000;

    // Overlapping check-ins: A takes p01–p12, B p08–p20, C p16–p30.
    PEOPLE.slice(0, 12).forEach((p, i) => mark(a, p, 'present', at(1) + i * 1000, taps));
    PEOPLE.slice(7, 20).forEach((p, i) => mark(b, p, 'present', at(2) + i * 1000, taps));
    PEOPLE.slice(15, 30).forEach((p, i) => mark(c, p, 'present', at(3) + i * 1000, taps));

    // Conflicts on purpose:
    // p10: A checked in at minute 1, B undoes at minute 10 -> absent.
    await mark(b, 'p10', 'absent', at(10), taps);
    // p18: C undoes at minute 5, B checks in again at minute 12 -> present (B's tap is later).
    await mark(c, 'p18', 'absent', at(5), taps);
    await mark(b, 'p18', 'present', at(12), taps);
    // p03: A marks away (Sick) at minute 15 after checking in -> away.
    await mark(a, 'p03', 'away', at(15), taps);
    // p25: C marks away at minute 20; A checks in at minute 8 -> away (C's tap is later).
    await mark(c, 'p25', 'away', at(20), taps);
    await mark(a, 'p25', 'present', at(8), taps);
    // p30: everyone taps; C's undo at minute 25 is the latest -> absent.
    await mark(a, 'p30', 'present', at(21), taps);
    await mark(b, 'p30', 'present', at(22), taps);
    await mark(c, 'p30', 'absent', at(25), taps);

    // Reconnect so that the latest taps land first and older ones arrive after them.
    for (const u of [c, b, a]) {
      await enableNetwork(u.db);
      await u.sync.settled();
    }

    // Expected: for each person, the state of the latest tap.
    const expected = new Map<string, AttendanceState>();
    for (const t of [...taps].sort((x, y) => x.tapAt - y.tapAt)) expected.set(t.personId, t.state);

    // What the database holds (read as an Elder, rules on).
    const elder = env
      .authenticatedContext('u-elder', {
        roles: ['member', 'elder'],
        personId: 'p-elder',
        familyId: null,
        auth_time: Math.floor(Date.now() / 1000) - 60,
      })
      .firestore();
    const actual = new Map<string, AttendanceState>();
    const snap = await elder.collection('attendance').where('serviceId', '==', SVC).get();
    snap.forEach((d) => actual.set(d.get('personId'), d.get('state')));

    expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected));

    const count = (m: Map<string, AttendanceState>, s: AttendanceState) =>
      [...m.values()].filter((v) => v === s).length;
    expect({ present: count(actual, 'present'), away: count(actual, 'away'), absent: count(actual, 'absent') }).toEqual(
      {
        present: 26,
        away: 2,
        absent: 2,
      },
    );
    expect(actual.size).toBe(30);

    // Every change ended in a recorded state; none needs attention.
    for (const u of [a, b, c]) {
      const ops = await u.sync.list();
      expect(ops.filter((o) => o.state === 'pending' || o.state === 'attention')).toEqual([]);
      expect(ops.every((o) => o.state === 'done' || o.state === 'superseded')).toBe(true);
    }
    const superseded = (await Promise.all([a, b, c].map((u) => u.sync.list(['superseded'])))).flat();
    // Older taps that reached the database after a newer one were refused and recorded, not lost.
    expect(superseded.length).toBeGreaterThan(0);
  });

  it('sends a change made too late to the Conflicts list for an Elder, instead of dropping it', async () => {
    const u = usher('late');
    const old = serviceId('2020-01-04', 'sabbath-service');
    const op = await u.sync.submit({
      path: `attendance/${attendanceId(old, 'p01')}`,
      data: {
        serviceId: old,
        serviceDate: '2020-01-04',
        meeting: 'Sabbath Service',
        personId: 'p01',
        state: 'present',
        reason: null,
      },
      byFields: ['by'],
      stamp: ['updatedAt'],
      label: 'Check in p01',
      referTo: 'conflicts',
    });
    await u.sync.settled();
    expect((await u.sync.list()).map((o) => o.state)).toEqual(['referred']);
    let filed = false;
    await env.withSecurityRulesDisabled(async (ctx) => {
      filed = (await ctx.firestore().doc(`conflicts/${op.opId}`).get()).exists;
    });
    expect(filed).toBe(true);
  });

  it('keeps any other refused change on Needs attention until retried or discarded', async () => {
    const u = usher('odd');
    const bad = await u.sync.submit({
      path: `attendance/${attendanceId(SVC, 'p02')}`,
      data: { serviceId: SVC, serviceDate: TODAY, meeting: 'Sabbath Service', personId: 'p02', state: 'late' },
      byFields: ['by'],
      stamp: ['updatedAt'],
      label: 'Odd change',
    });
    await u.sync.settled();
    const counts: { pending: number; attention: number }[] = [];
    u.sync.onCounts((c) => counts.push(c));
    const [held] = await u.sync.list(['attention']);
    expect(held.opId).toBe(bad.opId);
    expect(held.problem).toMatch(/did not accept/);
    expect(await u.sync.retry(bad.opId)).toBe('attention');
    await u.sync.discard(bad.opId);
    expect((await u.sync.list()).map((o) => o.state)).toEqual(['discarded']);
    await new Promise((r) => setTimeout(r, 10));
    expect(counts.at(-1)).toEqual({ pending: 0, attention: 0 });
  });

  it('removes a record through the outbox too; removing what is already gone is done', async () => {
    const u = usher('del');
    await u.sync.submit({
      path: 'birthdays/p-zed',
      data: { name: 'Zed Banda', md: '12-25' },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: 'Birthday',
    });
    await u.sync.settled();
    const gone = await u.sync.submit({ path: 'birthdays/p-zed', data: {}, delete: true, label: 'Remove birthday' });
    const again = await u.sync.submit({ path: 'birthdays/p-zed', data: {}, delete: true, label: 'Remove again' });
    await u.sync.settled();
    const { getDoc, doc } = await import('firebase/firestore');
    expect((await getDoc(doc(u.db, 'birthdays/p-zed'))).exists()).toBe(false);
    const done = (await u.sync.list()).filter((o) => o.opId === gone.opId || o.opId === again.opId).map((o) => o.state);
    expect(done).toEqual(['done', 'done']);
  });

  it('adds a visitor made offline and checks them in under the id made on the phone', async () => {
    const u = usher('visitor');
    const { addPerson, checkIn } = await import('../../src/screens/checkin/actions');
    const svc = { id: SVC, date: TODAY, meeting: { name: 'Sabbath Service', slug: 'sabbath-service', days: [6] } };
    await disableNetwork(u.db);
    const { id } = await addPerson(u.sync, { kind: 'visitor', first: 'Chipo', last: '', gender: null, phone: '' }, svc);
    await enableNetwork(u.db);
    await u.sync.settled();
    const ops = await u.sync.list();
    expect(ops.map((o) => [o.label, o.state, o.problem ?? ''])).toEqual([
      ['Add visitor Chipo', 'done', ''],
      ['Check in Chipo', 'done', ''],
    ]);
    void checkIn;
    expect(id).toMatch(/^v-/);
  });
});
