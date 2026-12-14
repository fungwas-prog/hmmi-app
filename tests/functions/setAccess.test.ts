/**
 * Sign-in with roles, end to end, on the Auth, Firestore and Functions emulators.
 * Run with: npm run test:functions
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { claimsFrom } from '../../shared/roles';

const PROJECT = 'demo-hmmi';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];

/** One signed-in person with their own app instance, as on their own phone. */
async function phone(name: string) {
  const app = initializeApp(
    { projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' },
    `${name}-${apps.length}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  // The Auth emulator accepts an unsigned Google token.
  const fake = JSON.stringify({ sub: `google-${name}`, email: `${name}@example.com`, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return { auth, db, setAccess: httpsCallable(fns, 'setAccess'), claimAccess: httpsCallable(fns, 'claimAccess') };
}

async function claimsOf(auth: Auth) {
  const token = await auth.currentUser!.getIdTokenResult(true);
  return claimsFrom(token.claims);
}

async function errorCode(p: Promise<unknown>) {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [id, name] of [
      ['p-admin', 'Pat Admin'],
      ['p-elder', 'Eli Elder'],
      ['p-ann', 'Ann Phiri'],
      ['p-joe', 'Joe Mwale'],
    ])
      await setDoc(doc(db, `people/${id}`), { name, kind: 'member', familyId: null, phone: null });
  });
});

afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env?.cleanup();
});

describe('sign-in with roles', () => {
  it('gives a newly signed-in account no roles and no church data', async () => {
    const ann = await phone('ann');
    expect(await claimsOf(ann.auth)).toBeNull();
    expect(await errorCode(getDoc(doc(ann.db, 'people/p-ann')))).toBe('permission-denied');
  });

  it('bootstraps the first Admin with the script, then the Admin grants roles from the app', async () => {
    const pat = await phone('pat');
    execFileSync('node', ['functions/scripts/grant-admin.mjs', 'pat@example.com', 'p-admin'], {
      env: { ...process.env, GCLOUD_PROJECT: PROJECT },
      stdio: 'pipe',
    });
    expect((await claimsOf(pat.auth))?.roles).toEqual(['member', 'admin']);

    const ann = await phone('ann');
    await pat.setAccess({ email: 'ann@example.com', personId: 'p-ann', familyId: null, roles: ['usher'] });
    expect(await claimsOf(ann.auth)).toEqual({ roles: ['member', 'usher'], personId: 'p-ann', familyId: null });

    // The new role takes effect in the database rules straight away.
    expect(await errorCode(getDoc(doc(ann.db, 'people/p-joe')))).toBe('ok');

    // The app can watch its own account document to know when to refresh.
    const mine = await getDoc(doc(ann.db, `users/${ann.auth.currentUser!.uid}`));
    expect(mine.get('roles')).toEqual(['member', 'usher']);
  });

  it('enforces one Google account per person', async () => {
    const pat = await phone('pat');
    await phone('impostor');
    const code = await errorCode(
      pat.setAccess({ email: 'impostor@example.com', personId: 'p-ann', familyId: null, roles: ['member'] }),
    );
    expect(code).toBe('functions/already-exists');
  });

  it('limits Elders to Member, Usher and Care, and never their own account', async () => {
    const pat = await phone('pat');
    const eli = await phone('eli');
    await phone('joe');
    await pat.setAccess({ email: 'eli@example.com', personId: 'p-elder', familyId: null, roles: ['elder'] });
    await eli.auth.currentUser!.getIdToken(true);

    expect(
      await errorCode(eli.setAccess({ email: 'joe@example.com', personId: 'p-joe', familyId: null, roles: ['care'] })),
    ).toBe('ok');
    expect(
      await errorCode(
        eli.setAccess({ email: 'joe@example.com', personId: 'p-joe', familyId: null, roles: ['treasurer'] }),
      ),
    ).toBe('functions/permission-denied');
    expect(
      await errorCode(
        eli.setAccess({ email: 'eli@example.com', personId: 'p-elder', familyId: null, roles: ['admin'] }),
      ),
    ).toBe('functions/permission-denied');
  });

  it('refuses ushers', async () => {
    const ann = await phone('ann');
    await ann.auth.currentUser!.getIdToken(true);
    expect(
      await errorCode(ann.setAccess({ email: 'joe@example.com', personId: 'p-joe', familyId: null, roles: ['usher'] })),
    ).toBe('functions/permission-denied');
  });

  it('links a migrated member on first sign-in by their verified email, with their roster roles', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'people/MEM0042'), {
        name: 'Joseph Mwale',
        kind: 'member',
        familyId: null,
        phone: null,
      });
      await setDoc(doc(ctx.firestore(), 'pendingAccess/joseph@example.com'), {
        personId: 'MEM0042',
        familyId: null,
        roles: ['member', 'usher'],
        source: 'v55',
      });
    });
    const joseph = await phone('joseph');
    const claim = joseph.claimAccess;
    expect((await claim({})).data).toEqual({ claimed: true, roles: ['member', 'usher'] });
    expect(await claimsOf(joseph.auth)).toEqual({ roles: ['member', 'usher'], personId: 'MEM0042', familyId: null });
    // Once only.
    expect((await claim({})).data).toEqual({ claimed: false });
  });

  it('keeps access waiting for someone who has not signed in yet, applied on their first sign-in', async () => {
    const pat = await phone('pat');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'people/MEM0077'), {
        name: 'Mary Banda',
        kind: 'member',
        familyId: null,
        phone: null,
      });
    });
    const r = await pat.setAccess({ email: 'mary@example.com', personId: 'MEM0077', familyId: null, roles: ['usher'] });
    expect(r.data).toEqual({ pending: true, roles: ['member', 'usher'] });
    const mary = await phone('mary');
    expect((await mary.claimAccess({})).data).toEqual({ claimed: true, roles: ['member', 'usher'] });
    expect((await claimsOf(mary.auth))?.personId).toBe('MEM0077');
  });

  it('removes all access with an empty role list and frees the person for another account', async () => {
    const pat = await phone('pat');
    await pat.setAccess({ email: 'ann@example.com', personId: 'p-ann', familyId: null, roles: [] });
    expect(
      await errorCode(
        pat.setAccess({ email: 'impostor@example.com', personId: 'p-ann', familyId: null, roles: ['member'] }),
      ),
    ).toBe('ok');
  });
});

describe('church emails after a service', () => {
  it('emails those with an address once each, from Elders only', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'people/p-ann/private/profile'), { email: 'ann.phiri@example.com' });
    });
    const pat = await phone('pat'); // the Admin from above
    const fns = getFunctions(pat.auth.app, 'africa-south1');
    connectFunctionsEmulator(fns, '127.0.0.1', 5001);
    const send = httpsCallable(fns, 'sendServiceEmails');
    const req = {
      serviceId: '2026-12-12~sabbath-service',
      serviceName: 'Sabbath Service',
      audience: 'came',
      template: 'Dear {name}, thank you – {church}',
      personIds: ['p-ann', 'p-joe'],
    };
    expect((await send(req)).data).toEqual({ sent: 1, already: 0, noEmail: 1, failed: [] });
    expect((await send(req)).data).toEqual({ sent: 0, already: 1, noEmail: 1, failed: [] });
    const log = await getDoc(doc(pat.db, 'messageLog/2026-12-12~sabbath-service_p-ann_email'));
    expect(log.get('channel')).toBe('email');

    const nobody = await phone('nobody');
    const theirs = httpsCallable(getFunctions(nobody.auth.app, 'africa-south1'), 'sendServiceEmails');
    connectFunctionsEmulator(getFunctions(nobody.auth.app, 'africa-south1'), '127.0.0.1', 5001);
    expect(await errorCode(theirs(req))).toBe('functions/permission-denied');
    expect(await errorCode(send({ ...req, personIds: [] }))).toBe('functions/invalid-argument');
  });
});
