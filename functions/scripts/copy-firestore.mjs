#!/usr/bin/env node
/**
 * Copies a whole Firestore database (every collection and subcollection, same ids)
 * through a local file, so each side can sign in with its own credentials.
 *
 *   GCLOUD_PROJECT=<from> node functions/scripts/copy-firestore.mjs export <file.json>
 *   GCLOUD_PROJECT=<to>   node functions/scripts/copy-firestore.mjs import <file.json> [--dry-run]
 *
 * Accounts belong to one project: `users` and `personLinks` are not copied as they
 * are; each account's roles become a pendingAccess entry (by email), applied when the
 * person first signs in to the other project. Importing writes over documents with the
 * same id and deletes nothing. Keep the file private and delete it afterwards.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { GeoPoint, getFirestore, Timestamp } from 'firebase-admin/firestore';

const [mode, file, ...flags] = process.argv.slice(2);
if (!['export', 'import'].includes(mode) || !file || !process.env.GCLOUD_PROJECT) {
  console.error('Usage: GCLOUD_PROJECT=<project> copy-firestore.mjs export|import <file.json> [--dry-run]');
  process.exit(2);
}
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });

const pack = (v) =>
  v instanceof Timestamp
    ? { __t: [v.seconds, v.nanoseconds] }
    : v instanceof GeoPoint
      ? { __g: [v.latitude, v.longitude] }
      : Array.isArray(v)
        ? v.map(pack)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]))
          : v;
const unpack = (v) =>
  v && typeof v === 'object' && !Array.isArray(v) && '__t' in v
    ? new Timestamp(v.__t[0], v.__t[1])
    : v && typeof v === 'object' && !Array.isArray(v) && '__g' in v
      ? new GeoPoint(v.__g[0], v.__g[1])
      : Array.isArray(v)
        ? v.map(unpack)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]))
          : v;

if (mode === 'export') {
  const docs = {};
  // Top-level collections in full; subcollections (the app has them under people:
  // private, photo, history) by name across the whole database, found by looking
  // under the first few documents of each collection. Far fewer requests than
  // asking every document.
  const subNames = new Set(['private', 'photo', 'history']);
  for (const col of await db.listCollections()) {
    const snap = await col.get();
    for (const d of snap.docs) docs[d.ref.path] = pack(d.data());
    for (const ref of (await col.listDocuments()).slice(0, 5))
      for (const sub of await ref.listCollections()) subNames.add(sub.id);
  }
  for (const name of subNames) {
    const snap = await db.collectionGroup(name).get();
    for (const d of snap.docs) docs[d.ref.path] = pack(d.data());
  }
  writeFileSync(file, JSON.stringify(docs));
  const per = {};
  for (const p of Object.keys(docs)) {
    const top = p
      .split('/')
      .filter((_, i) => i % 2 === 0)
      .join('/');
    per[top] = (per[top] ?? 0) + 1;
  }
  console.log(`Exported ${Object.keys(docs).length} documents from ${process.env.GCLOUD_PROJECT}:`, per);
} else {
  const docs = JSON.parse(readFileSync(file, 'utf8'));
  const writes = [];
  const pending = {};
  for (const [path, data] of Object.entries(docs)) {
    const top = path.split('/')[0];
    if (top === 'personLinks') continue;
    if (top === 'users') {
      // An account here becomes access waiting for the same person's first sign-in there.
      if (data.email && data.personId && Array.isArray(data.roles) && data.roles.length)
        pending[String(data.email).toLowerCase()] = {
          personId: data.personId,
          familyId: data.familyId ?? null,
          roles: data.roles,
          source: 'copied',
        };
      continue;
    }
    writes.push([path, data]);
  }
  for (const [email, a] of Object.entries(pending)) writes.push([`pendingAccess/${email}`, a]);
  const per = {};
  for (const [p] of writes) {
    const top = p
      .split('/')
      .filter((_, i) => i % 2 === 0)
      .join('/');
    per[top] = (per[top] ?? 0) + 1;
  }
  console.log(
    `${flags.includes('--dry-run') ? 'Would write' : 'Writing'} ${writes.length} documents to ${process.env.GCLOUD_PROJECT}:`,
    per,
  );
  if (flags.includes('--dry-run')) process.exit(0);
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [p, data] of writes.slice(i, i + 400)) batch.set(db.doc(p), unpack(data));
    await batch.commit();
  }
  // Read back and check.
  let missing = 0;
  for (let i = 0; i < writes.length; i += 300) {
    const got = await db.getAll(...writes.slice(i, i + 300).map(([p]) => db.doc(p)));
    missing += got.filter((d) => !d.exists).length;
  }
  console.log(missing ? `✗ ${missing} documents missing after writing` : `✓ All ${writes.length} documents are there.`);
  process.exit(missing ? 1 : 0);
}
