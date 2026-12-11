#!/usr/bin/env node
/**
 * Copies the church Sheet (Version 55) into Firestore, then checks every
 * total against the Sheet. Keeps Version 55's ids, so it can be run again
 * (at cut-over) without making duplicates.
 *
 *   npm --prefix functions run build
 *   GCLOUD_PROJECT=<project> node functions/scripts/migrate-sheet.mjs <export.xlsx> [--dry-run] [--admin <email>]…
 *
 * <export.xlsx>: the Sheet downloaded as Excel (File > Download > Microsoft Excel).
 * Against the emulator, also set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST.
 * --dry-run reads the Sheet and prints the plan's totals without writing.
 * --remove-test-seed: Test project only; first deletes the made-up people and families that
 *   seed-test.mjs created (ids starting "test-"), so they do not mix with the real roll.
 * --admin <email> (repeatable): Version 55's Admins (set in its code, not the roster). They get
 *   Admin on top of their roster roles, and an existing account is linked to their record now.
 */
import ExcelJS from 'exceljs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { applyAccessChange, parseAccessRequest } from '../lib/functions/src/access.js';
import { planMigration, totals } from '../lib/functions/src/migrate.js';

const [file, ...flags] = process.argv.slice(2);
const dryRun = flags.includes('--dry-run');
const admins = flags.flatMap((f, i) => (f === '--admin' && flags[i + 1] ? [flags[i + 1].toLowerCase()] : []));
if (!file) {
  console.error('Usage: migrate-sheet.mjs <export.xlsx> [--dry-run]');
  process.exit(2);
}

// ---- Read the Sheet export --------------------------------------------------

function cell(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cell(v.result);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    if ('hyperlink' in v) return v.hyperlink;
  }
  return v;
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const sheet = {};
wb.eachSheet((ws) => {
  const header = [];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const values = row.values.slice(1).map(cell);
    if (n === 1) return values.forEach((h, i) => (header[i] = String(h ?? '').trim()));
    if (!values.some((v) => v !== null && v !== '')) return;
    const o = {};
    header.forEach((h, i) => h && (o[h] = values[i] ?? null));
    rows.push(o);
  });
  sheet[ws.name] = rows;
});

const today = new Date().toISOString().slice(0, 10);
const plan = planMigration(sheet, today);
for (const email of admins) {
  const a = plan.access.get(email);
  if (!a) {
    console.error(`--admin ${email}: no member record in the Sheet has this email.`);
    process.exit(2);
  }
  if (!a.roles.includes('admin')) a.roles.push('admin');
}
const want = totals(plan);

// Independent count straight from the raw rows: unique (member, date, service) check-ins.
const sourceCheckins = new Set(
  (sheet.LOG_ATTENDANCE ?? [])
    .filter((a) => a.Member_ID && a.Date && a.Service && plan.people.has(String(a.Member_ID).trim()))
    .map(
      (a) => `${String(a.Member_ID).trim()}|${new Date(a.Date).toISOString().slice(0, 10)}|${String(a.Service).trim()}`,
    ),
).size;

console.log('Sheet:', JSON.stringify(plan.report.source));
console.log(
  `Plan: ${want.people} people (${want.activeMembers} active members, ${want.visitors} visitors), ${want.families} families, ` +
    `${want.attendance} attendance records (${sourceCheckins} unique check-ins in the Sheet, ${plan.report.duplicatesCollapsed} duplicates collapsed), ` +
    `${plan.meetings.length} meetings, ${plan.funds.length} finance funds, ${plan.access.size} accounts to link by email`,
);
if (plan.report.skipped.length) console.log('Skipped:', plan.report.skipped.length, plan.report.skipped.slice(0, 10));
if (dryRun) process.exit(0);

// ---- Write ------------------------------------------------------------------

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });
const auth = getAuth();
const now = Timestamp.now();

if (flags.includes('--remove-test-seed')) {
  const project = process.env.GCLOUD_PROJECT ?? '';
  if (!/-test$|^demo-/.test(project)) {
    console.error(`--remove-test-seed: refusing on "${project}"; only the Test project.`);
    process.exit(2);
  }
  const fake = [];
  for (const col of ['people', 'families']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) if (d.id.startsWith('test-')) fake.push(d.ref);
  }
  for (let i = 0; i < fake.length; i += 400) {
    const batch = db.batch();
    for (const ref of fake.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }
  console.log(`Removed ${fake.length} made-up test records.`);
}
const meta = (opId) => ({ opId, device: 'v55-migration', tapAt: now });

const writes = [];
for (const [id, f] of plan.families)
  writes.push([
    `families/${id}`,
    {
      name: f.name,
      createdBy: 'migration',
      createdAt: now,
      updatedBy: 'migration',
      updatedAt: now,
      ...meta(`v55:${id}`),
    },
  ]);
for (const [id, p] of plan.people) {
  writes.push([
    `people/${id}`,
    { ...p.roll, createdBy: 'migration', createdAt: now, updatedBy: 'migration', updatedAt: now, ...meta(`v55:${id}`) },
  ]);
  writes.push([
    `people/${id}/private/profile`,
    { ...p.profile, updatedBy: 'migration', updatedAt: now, ...meta(`v55:${id}:profile`) },
  ]);
}
for (const [id, a] of plan.attendance)
  writes.push([
    `attendance/${id}`,
    {
      serviceId: a.serviceId,
      serviceDate: a.serviceDate,
      meeting: a.meeting,
      personId: a.personId,
      state: a.state,
      reason: a.reason,
      note: a.note,
      by: 'migration',
      updatedAt: now,
      opId: `v55:${a.sourceId}`.slice(0, 64),
      device: 'v55-migration',
      tapAt: Timestamp.fromDate(a.tapAt),
    },
  ]);
writes.push(['config/meetings', { meetings: plan.meetings }]);
writes.push(['config/finance', { funds: plan.funds }]);
for (const [email, a] of plan.access) writes.push([`pendingAccess/${email}`, { ...a, source: 'v55', writtenAt: now }]);

for (let i = 0; i < writes.length; i += 400) {
  const batch = db.batch();
  for (const [path, data] of writes.slice(i, i + 400))
    batch.set(db.doc(path), data, { merge: path.startsWith('pendingAccess/') });
  await batch.commit();
}
console.log(`Wrote ${writes.length} documents.`);

// Accounts that already exist (signed in before the migration) are linked now.
let linked = 0;
for (const [email, a] of plan.access) {
  const user = await auth.getUserByEmail(email).catch(() => null);
  // Already linked accounts keep their roles, except Admins named on the command line.
  if (!user || (user.customClaims?.roles && !admins.includes(email))) continue;
  const parsed = parseAccessRequest({ email, ...a });
  if (!parsed.ok) continue;
  await applyAccessChange(db, auth, user.uid, parsed.request, 'migration');
  await db
    .doc(`pendingAccess/${email}`)
    .set({ appliedTo: user.uid, appliedAt: FieldValue.serverTimestamp() }, { merge: true });
  linked++;
}
if (linked) console.log(`Linked ${linked} existing accounts.`);

// ---- Check (the Phase 3 gate) -------------------------------------------------

async function readAll(paths) {
  const out = [];
  for (let i = 0; i < paths.length; i += 300)
    out.push(...(await db.getAll(...paths.slice(i, i + 300).map((p) => db.doc(p)))));
  return out;
}
const gotPeople = await readAll([...plan.people.keys()].map((id) => `people/${id}`));
const gotFamilies = await readAll([...plan.families.keys()].map((id) => `families/${id}`));
const gotAttendance = await readAll([...plan.attendance.keys()].map((id) => `attendance/${id}`));
const back = {
  people: new Map(gotPeople.filter((d) => d.exists).map((d) => [d.id, { roll: d.data() }])),
  families: new Map(gotFamilies.filter((d) => d.exists).map((d) => [d.id, d.data()])),
  attendance: new Map(gotAttendance.filter((d) => d.exists).map((d) => [d.id, d.data()])),
};
const got = totals(back);
const checks = [
  ['people', want.people, got.people],
  ['active members', want.activeMembers, got.activeMembers],
  ['visitors', want.visitors, got.visitors],
  ['families', want.families, got.families],
  ['attendance records', want.attendance, got.attendance],
  [
    'check-ins in the Sheet vs present records',
    sourceCheckins,
    Object.entries(got.perService)
      .filter(([k]) => k.endsWith(':present'))
      .reduce((s, [, v]) => s + v, 0),
  ],
  ['services with attendance', Object.keys(want.perService).length, Object.keys(got.perService).length],
  ['contributions (Sheet has none yet)', (sheet.FIN_RECEIPTS ?? []).length + (sheet.FIN_COLLECTIONS ?? []).length, 0],
];
const perServiceBad = Object.entries(want.perService).filter(([k, v]) => got.perService[k] !== v);
let ok = perServiceBad.length === 0;
for (const [label, a, b] of checks) {
  const same = a === b;
  ok &&= same;
  console.log(`${same ? '✓' : '✗'} ${label}: Sheet ${a}, Firestore ${b}`);
}
if (perServiceBad.length) console.log('✗ services that differ:', perServiceBad.slice(0, 10));
else
  console.log(`✓ every service's attendance matches (${Object.keys(want.perService).length} service-and-state counts)`);
console.log(ok ? 'All totals match.' : 'Totals differ: see above.');
process.exit(ok ? 0 : 1);
