#!/usr/bin/env node
/**
 * Shadow Sabbath check (Phase 5): Version 55's roll for one day, from a fresh Sheet
 * export, against what ushers recorded in 2.0 that day. Exits 1 unless they match.
 *
 *   npm --prefix functions run build
 *   GCLOUD_PROJECT=hmmi-activity-book node functions/scripts/compare-roll.mjs <export.xlsx> <YYYY-MM-DD>
 *
 * Records imported from the Sheet (device 'v55-migration') are left out of the 2.0 side.
 * Do not re-run migrate-sheet.mjs on Live during the shadow weeks: it would write
 * Version 55's marks over the ones ushers made in 2.0 (they share ids).
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readSheet } from './read-sheet.mjs';
import { planMigration } from '../lib/functions/src/migrate.js';
import { compareRolls } from '../lib/functions/src/shadow.js';

const [file, date] = process.argv.slice(2);
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !process.env.GCLOUD_PROJECT) {
  console.error('Usage: GCLOUD_PROJECT=<project> compare-roll.mjs <export.xlsx> <YYYY-MM-DD>');
  process.exit(2);
}

const plan = planMigration(await readSheet(file), date);
const v55 = [...plan.attendance.values()]
  .filter((a) => a.serviceDate === date)
  .map((a) => ({ serviceId: a.serviceId, personId: a.personId, state: a.state }));

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });
const snap = await db.collection('attendance').where('serviceDate', '==', date).get();
const made = snap.docs.filter((d) => d.get('device') !== 'v55-migration');
const v2 = made.map((d) => ({ serviceId: d.get('serviceId'), personId: d.get('personId'), state: d.get('state') }));

// Names: Version 55's from the Sheet, 2.0's new visitors from Firestore.
const names = new Map([...plan.people].map(([id, p]) => [id, p.roll.name]));
const unknown = [...new Set(v2.map((m) => m.personId).filter((id) => !names.has(id)))];
for (const d of unknown.length ? await db.getAll(...unknown.map((id) => db.doc(`people/${id}`))) : [])
  names.set(d.id, d.exists ? `${d.get('name')} (new in 2.0)` : d.id);
const who = (id) => names.get(id) ?? id;

const { services, match } = compareRolls(v55, v2);
console.log(`Shadow check for ${date}: Version 55 ${v55.length} marks, 2.0 ${v2.length} marks.`);
for (const s of services) {
  const ok = !s.onlyV55.length && !s.onlyV2.length && !s.differ.length;
  console.log(`${ok ? '✓' : '✗'} ${s.serviceId}: Version 55 ${s.v55}, 2.0 ${s.v2}, matching ${s.matched}`);
  for (const m of s.onlyV55) console.log(`    only in Version 55: ${who(m.personId)} (${m.state})`);
  for (const m of s.onlyV2) console.log(`    only in 2.0: ${who(m.personId)} (${m.state})`);
  for (const d of s.differ) console.log(`    differs: ${who(d.personId)} — Version 55 ${d.v55}, 2.0 ${d.v2}`);
}
if (!services.length) console.log('Nothing recorded that day in either app.');
console.log(match && services.length ? 'The rolls match.' : 'The rolls do not match yet.');
process.exit(match && services.length ? 0 : 1);
