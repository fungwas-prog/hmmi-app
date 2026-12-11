import { execFileSync } from 'node:child_process';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type { Role } from '../../shared/roles';

export const PROJECT = 'demo-hmmi';

export async function seedPeople(people: Record<string, string>) {
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [id, name] of Object.entries(people))
      await setDoc(doc(ctx.firestore(), `people/${id}`), { name, kind: 'member', familyId: null, phone: null });
  });
  await env.cleanup();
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
  const { app, auth } = await signedIn(adminEmail);
  await auth.currentUser!.getIdToken(true);
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  await httpsCallable(fns, 'setAccess')({ email, personId, familyId: null, roles });
  await deleteApp(app);
}
