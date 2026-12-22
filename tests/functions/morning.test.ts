/**
 * Money to confirm and the morning reminder, on the emulators: who is told, and only once a
 * day. Run with: npm run test:functions
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { churchDate } from '../../shared/attendance';

const PROJECT = 'demo-hmmi';
const today = churchDate(Date.now());
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];
async function phone(name: string) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' }, `mor-${name}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const fake = JSON.stringify({ sub: `mor-${name}`, email: `mor-${name}@example.com`, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return {
    auth,
    uid: auth.currentUser!.uid,
    call: async (fn: string, data: unknown = {}) => (await httpsCallable<unknown, unknown>(fns, fn)(data)).data,
  };
}
const at: Record<string, Awaited<ReturnType<typeof phone>>> = {};
const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
async function log(id: string) {
  let d: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    d = (await getDoc(doc(ctx.firestore(), `pushLog/${id}`))).data();
  });
  return d;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  const roles: Record<string, string[]> = { eli: ['elder'], tina: ['treasurer'], wit: ['member'], mo: ['member'] };
  for (const n of ['admin', ...Object.keys(roles)]) {
    await seed(`people/p-${n}`, { name: `${n} Person`, kind: 'member', familyId: null, phone: null });
    at[n] = await phone(n);
  }
  execFileSync('node', ['functions/scripts/grant-admin.mjs', 'mor-admin@example.com', 'p-admin'], {
    env: { ...process.env, GCLOUD_PROJECT: PROJECT },
    stdio: 'pipe',
  });
  await at.admin!.auth.currentUser!.getIdToken(true);
  for (const [n, r] of Object.entries(roles)) {
    await at.admin!.call('setAccess', {
      email: `mor-${n}@example.com`,
      personId: `p-${n}`,
      familyId: null,
      roles: r,
    });
    await at[n]!.auth.currentUser!.getIdToken(true);
    await seed(`pushTokens/tok-${n}`, { uid: at[n]!.uid, roles: r });
  }
  await seed('contributions/C2026-7KQ4M', {
    kind: 'collection',
    status: 'pending',
    date: today,
    amount: 250,
    fund: 'Offering',
    service: 'Sabbath Service',
    method: 'Cash',
    countedBy: 'Wit Person',
    countedById: 'p-wit',
    createdBy: at.tina!.uid,
  });
  await seed('plans/pl', {
    title: 'Overnight',
    kind: 'event',
    status: 'planning',
    date: today,
    members: { 'p-mo': { name: 'Mo', role: 'Helper', rights: [] } },
  });
  await seed('plans/pl/tasks/t1', { title: 'Hire the tent', type: 'task', whoIds: ['p-mo'], order: 1, done: false });
}, 60_000);
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('money received, to confirm', () => {
  it('tells the Elders and the witness, never the one who entered it', async () => {
    await at.tina!.call('notify', { kind: 'money', id: 'C2026-7KQ4M' });
    const d = await log('money_C2026-7KQ4M_recorded');
    expect([...(d?.to as string[])].sort()).toEqual(['tok-eli', 'tok-wit']);
  });
});

describe('the morning reminder', () => {
  const told = (n: string) => log(`morning_${today}_${at[n]!.uid}`);
  it('tells each person what is waiting for them, once a day', async () => {
    const r = (await at.admin!.call('morningNow')) as { told: number; waiting: number };
    expect(r.waiting).toBe(3);
    expect((await told('eli'))?.to).toEqual(['tok-eli']);
    expect((await told('wit'))?.to).toEqual(['tok-wit']);
    expect(String((await told('mo'))?.body)).toContain('Hire the tent');
    // The Treasurer entered it: nothing waits for them.
    expect(await told('tina')).toBeUndefined();
    expect(((await at.admin!.call('morningNow')) as { told: number }).told).toBe(0);
  });
  it('has a timer that tells nobody twice, and only answers a POST', async () => {
    const url = `http://127.0.0.1:5001/${PROJECT}/africa-south1/morningTimer`;
    expect((await fetch(url)).status).toBe(405);
    expect(await (await fetch(url, { method: 'POST' })).json()).toEqual({ told: 0, waiting: 3 });
  });
  it('is sent by an Admin only', async () => {
    await expect(at.eli!.call('morningNow')).rejects.toThrow(/For Admins/);
  });
});
