#!/usr/bin/env node
/**
 * Makes the first Admin, which the app itself cannot do.
 *
 *   npm --prefix functions run build
 *   node functions/scripts/grant-admin.mjs <email> <personId> [familyId]
 *
 * Against the emulator: set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 and
 * FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 and GCLOUD_PROJECT=demo-hmmi.
 * Against a real project: set GOOGLE_APPLICATION_CREDENTIALS to a service
 * account key for that project, and GCLOUD_PROJECT to its id.
 * The person must already exist in people/{personId}, and the account must
 * have signed in to the app once.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { applyAccessChange, parseAccessRequest } from '../lib/functions/src/access.js';

const [email, personId, familyId = null] = process.argv.slice(2);
if (!email || !personId) {
  console.error('Usage: grant-admin.mjs <email> <personId> [familyId]');
  process.exit(2);
}
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
// REST rather than gRPC, so the script also works behind HTTPS-only proxies.
// (The emulator needs no credentials over gRPC; REST would ask for real ones.)
getFirestore().settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });
const parsed = parseAccessRequest({ email, personId, familyId, roles: ['member', 'admin'] });
if (!parsed.ok) {
  console.error(parsed.message);
  process.exit(2);
}
const user = await getAuth().getUserByEmail(parsed.request.email);
await applyAccessChange(getFirestore(), getAuth(), user.uid, parsed.request, 'bootstrap-script');
console.log(`${email} is now an Admin linked to ${personId}. They must sign out and in again.`);
