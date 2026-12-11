#!/usr/bin/env node
/**
 * Copies Version 55's member photos into people/<id>/photo/portrait, where the
 * app shows them on a person's page (ushers and the person themself only).
 *
 *   GCLOUD_PROJECT=<project> node functions/scripts/import-photos.mjs <folder> [--dry-run] [--replace]
 *
 * <folder> holds <Member_ID>.jpg files (e.g. MEM-0002.jpg), already shrunk to a
 * portrait (at most 480 px, under 140 KB), as the app itself does. The photos are
 * private: keep them out of the repository and delete the folder afterwards.
 * A person who already has a portrait in 2.0 keeps it unless --replace is given.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const replace = args.includes('--replace');
if (!dir || !process.env.GCLOUD_PROJECT) {
  console.error(
    'Usage: GCLOUD_PROJECT=<project> node functions/scripts/import-photos.mjs <folder> [--dry-run] [--replace]',
  );
  process.exit(2);
}

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });

const MAX = 200000; // the security rules' limit on a portrait's data URL
const report = { written: 0, kept: 0, noPerson: [], tooLarge: [], notJpeg: [] };

for (const f of readdirSync(dir)
  .filter((f) => f.toLowerCase().endsWith('.jpg'))
  .sort()) {
  const id = f.slice(0, -4);
  const bytes = readFileSync(join(dir, f));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    report.notJpeg.push(id);
    continue;
  }
  const dataUrl = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  if (dataUrl.length >= MAX) {
    report.tooLarge.push(id);
    continue;
  }
  const person = db.doc(`people/${id}`);
  if (!(await person.get()).exists) {
    report.noPerson.push(id);
    continue;
  }
  const portrait = person.collection('photo').doc('portrait');
  if (!replace && (await portrait.get()).exists) {
    report.kept++;
    continue;
  }
  if (!dryRun) {
    await portrait.set({ dataUrl, updatedAt: FieldValue.serverTimestamp(), updatedBy: 'migration' });
  }
  report.written++;
}

console.log(`${dryRun ? 'Would write' : 'Wrote'} ${report.written} portraits; kept ${report.kept} already in 2.0.`);
for (const [k, label] of [
  ['noPerson', 'No such person'],
  ['tooLarge', 'Too large (shrink first)'],
  ['notJpeg', 'Not a JPEG'],
]) {
  if (report[k].length) console.log(`${label}: ${report[k].join(', ')}`);
}
process.exit(report.tooLarge.length || report.notJpeg.length ? 1 : 0);
