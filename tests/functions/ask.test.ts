/**
 * "Will you be there?" on the emulators: who may ask, and that only people on the event are
 * told, once a day. Run with: npm run test:functions
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const PROJECT = 'demo-hmmi';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];
async function phone(name: string) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' }, `ask-${name}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const fake = JSON.stringify({ sub: `ask-${name}`, email: `ask-${name}@example.com`, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return {
    auth,
    uid: auth.currentUser!.uid,
    call: httpsCallable(fns, 'setAccess'),
    ask: async (people: string[], send = true) =>
      (
        await httpsCallable<unknown, { app: string[]; told: string[]; notYet: string[] }>(
          fns,
          'askComing',
        )({ planId: 'pl', people, send })
      ).data,
  };
}
const at: Record<string, Awaited<ReturnType<typeof phone>>> = {};
const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  for (const n of ['admin', 'sec', 'mia', 'out']) {
    await seed(`people/p-${n}`, { name: `${n} Person`, kind: 'member', familyId: null, phone: null });
    at[n] = await phone(n);
  }
  execFileSync('node', ['functions/scripts/grant-admin.mjs', 'ask-admin@example.com', 'p-admin'], {
    env: { ...process.env, GCLOUD_PROJECT: PROJECT },
    stdio: 'pipe',
  });
  await at.admin!.auth.currentUser!.getIdToken(true);
  for (const n of ['sec', 'mia', 'out']) {
    await at.admin!.call({ email: `ask-${n}@example.com`, personId: `p-${n}`, familyId: null, roles: ['member'] });
    await at[n]!.auth.currentUser!.getIdToken(true);
    await seed(`pushTokens/tok-${n}`, { uid: at[n]!.uid, roles: ['member'] });
  }
  await seed('plans/pl', {
    title: 'Overnight',
    date: '2026-12-31',
    members: {
      'p-sec': { name: 'Sec', role: 'Secretary', rights: ['tasks'] },
      'p-mia': { name: 'Mia', role: 'Helper', rights: [] },
    },
  });
}, 60_000);
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('asking who is coming', () => {
  it('tells those on the event who have the app, and says who is not on it yet', async () => {
    const all = ['p-mia', 'p-out', 'p-none'];
    expect(await at.sec!.ask(all, false)).toEqual({
      app: expect.arrayContaining(['p-mia', 'p-out']),
      told: [],
      notYet: [],
    });
    const r = await at.sec!.ask(all);
    expect(r.told).toEqual(['p-mia']);
    expect(r.notYet).toEqual(['p-out']);
    // Asked again the same day: nobody is told twice.
    expect((await at.sec!.ask(['p-mia'])).told).toEqual(['p-mia']);
  });
  it('is for those who keep the event', async () => {
    await expect(at.mia!.ask(['p-sec'])).rejects.toThrow(/Not for this event/);
    await expect(at.out!.ask(['p-mia'])).rejects.toThrow(/Not for this event/);
  });
});
