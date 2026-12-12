#!/usr/bin/env node
/**
 * Copies the Sheet's Home tabs into Firestore: service notes, events (SCHEDULING),
 * announcements, departments and the volunteer roster. Touches nothing else, so it
 * is safe during the shadow Sabbaths (attendance is left alone). Re-running is safe.
 *
 *   npm --prefix functions run build
 *   GCLOUD_PROJECT=<project> node functions/scripts/import-home.mjs <export.xlsx> [--dry-run]
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { readSheet } from './read-sheet.mjs';
import { planHome } from '../lib/functions/src/home.js';

const [file, ...flags] = process.argv.slice(2);
if (!file || !process.env.GCLOUD_PROJECT) {
  console.error('Usage: GCLOUD_PROJECT=<project> import-home.mjs <export.xlsx> [--dry-run]');
  process.exit(2);
}
const sheet = await readSheet(file);
const people = new Set((sheet.DB_MEMBERS ?? []).map((m) => String(m.Member_ID ?? '').trim()).filter(Boolean));
const plan = planHome(sheet, people);
const sets = {
  serviceNotes: plan.serviceNotes,
  events: plan.events,
  announcements: plan.announcements,
  departments: plan.departments,
  roster: plan.roster,
};
console.log(
  Object.entries(sets)
    .map(([k, m]) => `${m.size} ${k}`)
    .join(', '),
);
if (plan.skipped.length) console.log('Skipped:', plan.skipped);
if (flags.includes('--dry-run')) process.exit(0);

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });
let batch = db.batch();
let n = 0;
for (const [col, map] of Object.entries(sets))
  for (const [id, data] of map) {
    batch.set(db.doc(`${col}/${id}`), { ...data, updatedBy: 'migration', updatedAt: FieldValue.serverTimestamp() });
    if (++n % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
await batch.commit();

// Read back and check.
let ok = true;
for (const [col, map] of Object.entries(sets)) {
  const got = (await db.getAll(...[...map.keys()].map((id) => db.doc(`${col}/${id}`)))).filter((d) => d.exists).length;
  const good = got === map.size;
  ok &&= good;
  console.log(`${good ? '✓' : '✗'} ${col}: Sheet ${map.size}, Firestore ${got}`);
}
process.exit(ok ? 0 : 1);
