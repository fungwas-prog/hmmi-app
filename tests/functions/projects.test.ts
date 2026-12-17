/**
 * Treasury-funded projects, on the Auth, Firestore and Functions emulators:
 * the server copies gifts to a project without the giver and keeps its totals.
 * Run with: npm run test:functions
 */
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, Timestamp } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

const PROJECT = 'demo-hmmi';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];

async function phone(name: string) {
  const app = initializeApp(
    { projectId: PROJECT, apiKey: 'demo-key', authDomain: 'localhost' },
    `pr-${name}-${apps.length}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const fns = getFunctions(app, 'africa-south1');
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  const fake = JSON.stringify({ sub: `google-${name}`, email: `${name}@example.com`, email_verified: true });
  await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  return { auth, db, refresh: httpsCallable<unknown, { ok?: boolean; retry?: boolean }>(fns, 'refreshProject') };
}

async function seed(path: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}
async function read(path: string) {
  let out: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = await getDoc(doc(ctx.firestore(), path));
    out = d.exists() ? d.data() : undefined;
  });
  return out;
}

const gift = (planId: string | null, amount: number, status: string, extra: Record<string, unknown> = {}) => ({
  kind: 'receipt',
  date: '2027-01-03',
  fund: 'Building Fund',
  amount,
  currency: 'ZMW',
  method: 'Cash',
  personId: 'p-ann',
  giverName: 'Ann Phiri',
  asFamily: false,
  note: 'In memory of my mother',
  reference: 'MM-555',
  status,
  createdBy: 'u-tr1',
  createdAt: Timestamp.now(),
  ...(planId ? { planId } : {}),
  ...extra,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await seed('people/p-admin', { name: 'Pat Admin', kind: 'member', familyId: null, phone: null });
  await seed('plans/roof', { kind: 'project', title: 'Church roof', date: '2027-06-30', status: 'planning' });
  await seed('plans/night', { kind: 'event', title: 'Crossover', date: '2026-12-31', status: 'planning' });
});

afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env?.cleanup();
});

describe('Treasury-funded projects', () => {
  it('is for signed-in church members only', async () => {
    const stranger = await phone('stranger');
    await expect(stranger.refresh({ planId: 'roof' })).rejects.toMatchObject({ code: 'functions/permission-denied' });
  });

  it('copies gifts to the project without the giver, and keeps its totals', async () => {
    const pat = await phone('pat');
    execFileSync('node', ['functions/scripts/grant-admin.mjs', 'pat@example.com', 'p-admin'], {
      env: { ...process.env, GCLOUD_PROJECT: PROJECT },
      stdio: 'pipe',
    });
    await pat.auth.currentUser!.getIdToken(true);

    await seed('contributions/R2027-AAAA1', gift('roof', 500, 'approved'));
    await seed('contributions/R2027-AAAA2', gift('roof', 120.5, 'pending'));
    await seed('contributions/R2027-AAAA3', gift('roof', 999, 'rejected'));
    await seed('contributions/R2027-AAAA4', gift(null, 70, 'approved'));
    await seed('expenseRequests/REQ-2027-AAAA1', { planId: 'roof', budgetLineId: 'l1', amount: 300, status: 'paid' });
    await seed('expenseRequests/REQ-2027-AAAA2', {
      planId: 'roof',
      budgetLineId: 'l1',
      amount: 50,
      status: 'submitted',
    });
    await seed('expenseRequests/REQ-2027-AAAA3', {
      planId: 'roof',
      budgetLineId: 'l2',
      amount: 80,
      status: 'rejected',
    });

    expect((await pat.refresh({ planId: 'roof' })).data).toEqual({ ok: true });
    const a = await read('plans/roof/allocations/R2027-AAAA1');
    expect(a).toEqual({ date: '2027-01-03', fund: 'Building Fund', amount: 500, kind: 'receipt', status: 'confirmed' });
    expect((await read('plans/roof/allocations/R2027-AAAA3'))?.status).toBe('voided');
    expect(await read('plans/roof/allocations/R2027-AAAA4')).toBeUndefined();
    const t = await read('plans/roof/money/totals');
    expect(t).toMatchObject({
      project: true,
      confirmed: 500,
      pending: 120.5,
      gifts: 2,
      requested: { l1: 350 },
      paid: 300,
    });

    // A second Treasurer's approval, then the refresh: confirmed goes up.
    await seed('contributions/R2027-AAAA2', gift('roof', 120.5, 'approved'));
    await pat.refresh({ planId: 'roof' });
    expect(await read('plans/roof/money/totals')).toMatchObject({ confirmed: 620.5, pending: 0 });

    // Running it again changes nothing.
    await pat.refresh({ planId: 'roof' });
    expect(await read('plans/roof/money/totals')).toMatchObject({ confirmed: 620.5, pending: 0, gifts: 2 });
  });

  it('asks the app to try again while the record is still on its way', async () => {
    const pat = await phone('pat');
    await pat.auth.currentUser!.getIdToken(true);
    expect((await pat.refresh({ planId: 'roof', wait: 'contributions/R2027-LATE1' })).data).toEqual({ retry: true });
    await seed('contributions/R2027-LATE1', gift('roof', 10, 'pending'));
    expect((await pat.refresh({ planId: 'roof', wait: 'contributions/R2027-LATE1', status: 'approved' })).data).toEqual(
      {
        retry: true,
      },
    );
    expect((await pat.refresh({ planId: 'roof', wait: 'contributions/R2027-LATE1' })).data).toEqual({ ok: true });
    await expect(pat.refresh({ planId: 'roof', wait: 'people/p-admin' })).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
    // An event keeps its spending only.
    expect((await pat.refresh({ planId: 'night' })).data).toEqual({ ok: true });
    expect(await read('plans/night/money/totals')).toMatchObject({ project: false, confirmed: 0 });
  });

  it('keeps a plan’s summary from its task tree', async () => {
    // Pat, made an Admin above.
    const pat = await phone('pat');
    const task = (title: string, extra: Record<string, unknown> = {}) => ({
      title,
      whoIds: [],
      whoOthers: [],
      due: null,
      done: false,
      ...extra,
    });
    await seed('plans/night/tasks/sound', task('Sound'));
    await seed('plans/night/tasks/mics', task('Mics', { parentId: 'sound', budget: 1200, quote: 'Shop B' }));
    await seed('plans/night/tasks/cables', task('Cables', { parentId: 'sound', done: true }));
    const fns = getFunctions(pat.auth.app, 'africa-south1');
    const call = httpsCallable<unknown, { ok?: boolean }>(fns, 'refreshPlanSummary');
    expect((await call({ planId: 'night' })).data).toMatchObject({ ok: true });
    expect((await read('plans/night'))?.summary).toMatchObject({
      pct: 50,
      done: 1,
      total: 2,
      est: 1200,
      waitingApprovalCount: 1,
      waitingApprovalAmount: 1200,
    });
    await expect(call({ planId: '../x' })).rejects.toMatchObject({ code: 'functions/invalid-argument' });
  });
});

describe('Treasury summary', () => {
  it('keeps cash in hand, what is held and what is free to approve', async () => {
    // Pat was made Admin above.
    const pat = await phone('pat');
    await pat.auth.currentUser!.getIdToken(true);
    const fns = getFunctions(pat.auth.app, 'africa-south1');
    const refresh = httpsCallable<unknown, { ok: boolean }>(fns, 'refreshTreasury');

    // Only money from the opening date counts; older records were before the opening balance.
    await seed('config/approvals', {
      threshold: 500,
      eldersNeeded: 2,
      routine: ['Fuel'],
      openingBalance: 1000,
      openingDate: '2028-01-01',
    });
    const at = { date: '2028-02-01' };
    await seed('contributions/R2028-TS001', gift('roof', 400, 'approved', at));
    await seed('contributions/R2028-TS002', gift(null, 100, 'approved', { ...at, pledgeId: 'PL-2028-aaaa' }));
    await seed('contributions/R2028-TS003', gift(null, 60, 'pending', at));
    await seed('expenseRequests/REQ-2028-TS001', { amount: 300, status: 'paid', paidDate: '2028-02-02' });
    await seed('expenseRequests/REQ-2028-TS002', { planId: 'roof', amount: 250, status: 'approved' });
    await seed('pledges/PL-2028-aaaa', { giverName: 'Ann Phiri', fund: 'Building Fund', amount: 500, status: 'open' });
    await seed('pledges/PL-2028-bbbb', { giverName: 'Ben', fund: 'Building Fund', amount: 900, status: 'closed' });

    expect((await refresh({})).data).toMatchObject({ ok: true });
    expect(await read('treasury/summary')).toMatchObject({
      received: 500,
      unconfirmed: 60,
      paidOut: 300,
      cash: 1200,
      held: 250,
      free: 950,
      promised: 400,
      projects: { roof: { received: 400, paid: 0, held: 250 } },
    });
  });
});
