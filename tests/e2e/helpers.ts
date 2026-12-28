import { execFileSync } from 'node:child_process';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { Role } from '../../shared/roles';

export const PROJECT = 'demo-hmmi';

export async function seedPeople(people: Record<string, string>, extra?: Record<string, Record<string, unknown>>) {
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  // (Pages left open by the tests before may still be writing: a wipe that finds the data
  // locked is tried again.)
  for (let i = 0; ; i++) {
    try {
      await env.clearFirestore();
      break;
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await Promise.all(
      Object.entries(people).map(([id, name]) =>
        setDoc(doc(db, `people/${id}`), { name, kind: 'member', familyId: null, phone: null }),
      ),
    );
    for (const [path, data] of Object.entries(extra ?? {})) await setDoc(doc(db, path), data);
  });
  await env.cleanup();
}

const FIRST = [
  'Grace',
  'Joseph',
  'Mary',
  'Peter',
  'Ruth',
  'Daniel',
  'Esther',
  'John',
  'Naomi',
  'Samuel',
  'Lydia',
  'Paul',
];
const LAST = [
  'Banda',
  'Phiri',
  'Mwale',
  'Tembo',
  'Zulu',
  'Mulenga',
  'Chanda',
  'Bwalya',
  'Sakala',
  'Lungu',
  'Daka',
  'Ngoma',
];

/** A roll the size of the church's: 143 people with distinct names. */
export function roll(size = 143): Record<string, string> {
  const people: Record<string, string> = {};
  for (let i = 0; i < size; i++)
    people[`p${String(i).padStart(3, '0')}`] = `${FIRST[i % 12]} ${LAST[Math.floor(i / 12) % 12]} ${i}`;
  return people;
}

/** Signs an account in to the Auth emulator once, as its first visit to the app would. */
async function signedIn(email: string) {
  const app = initializeApp(
    { projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' },
    `${email}-${Date.now()}`,
  );
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const fake = JSON.stringify({ sub: `google-${email}`, email, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return { app, auth };
}

export async function makeAdmin(email: string, personId: string) {
  const { app } = await signedIn(email);
  execFileSync('node', ['functions/scripts/grant-admin.mjs', email, personId], {
    env: { ...process.env, GCLOUD_PROJECT: PROJECT },
    stdio: 'pipe',
  });
  await deleteApp(app);
}

/** An Admin grants roles through the setAccess function, as from the admin screen. */
export async function grant(adminEmail: string, email: string, personId: string, roles: Role[]) {
  // setAccess needs the account to exist, as after its first visit to the app.
  await deleteApp((await signedIn(email)).app);
  const { app, auth } = await signedIn(adminEmail);
  await auth.currentUser!.getIdToken(true);
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  await httpsCallable(fns, 'setAccess')({ email, personId, familyId: null, roles });
  await deleteApp(app);
}

/** Reads documents with the rules off, to check what the app wrote. */
export async function readAll(collectionPath: string) {
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  let out: { id: string; data: Record<string, unknown> }[] = [];
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snap = await ctx.firestore().collection(collectionPath).get();
    out = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  });
  await env.cleanup();
  return out;
}

/** Opens a screen: from the tab bar when it is there, otherwise through More. */
/** Changes fields of a record as the server would (past the rules), to set a scene. */
export async function patch(path: string, data: Record<string, unknown>) {
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(path).set(data, { merge: true }));
  await env.cleanup();
}

export async function openTab(page: import('@playwright/test').Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  const tab = nav.getByRole('button', { name, exact: true });
  if (await tab.count()) return tab.click();
  await nav.getByRole('button', { name: 'More', exact: true }).click();
  await page.locator('main').getByRole('button', { name, exact: true }).click();
}
