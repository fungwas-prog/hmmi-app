#!/usr/bin/env node
/**
 * Fills the birthdays list (day and month only, for Home) from people's dates of birth.
 * The full date stays in the private details. Safe to run again.
 *
 *   GCLOUD_PROJECT=<project> node functions/scripts/sync-birthdays.mjs [--dry-run]
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

if (!process.env.GCLOUD_PROJECT) {
  console.error('Usage: GCLOUD_PROJECT=<project> sync-birthdays.mjs [--dry-run]');
  process.exit(2);
}
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });

const people = new Map((await db.collection('people').get()).docs.map((d) => [d.id, d]));
const writes = [];
for (const p of (await db.collectionGroup('private').get()).docs) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(p.get('birthDate') ?? ''));
  const person = people.get(p.ref.parent.parent.id);
  if (!m || !person || person.get('mergedInto') || ['deceased', 'transferred'].includes(person.get('status'))) continue;
  writes.push([person.id, { name: String(person.get('name') ?? '').trim(), md: `${m[1]}-${m[2]}` }]);
}
console.log(`${writes.length} birthdays (day and month)`);
if (process.argv.includes('--dry-run')) process.exit(0);
const batch = db.batch();
for (const [id, b] of writes)
  batch.set(db.doc(`birthdays/${id}`), { ...b, updatedBy: 'migration', updatedAt: FieldValue.serverTimestamp() });
await batch.commit();
const got = (await db.getAll(...writes.map(([id]) => db.doc(`birthdays/${id}`)))).filter((d) => d.exists).length;
console.log(got === writes.length ? `✓ All ${got} written.` : `✗ ${got} of ${writes.length} written`);
