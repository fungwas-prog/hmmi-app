#!/usr/bin/env node
/**
 * Fills the Test project with a made-up roll (143 people) and Version 55's
 * meetings, so ushers can try Check-In before the real data is migrated in
 * Phase 3. Refuses any project whose id does not end in "-test" or start with "demo-".
 *
 *   GCLOUD_PROJECT=hmmi-activity-book-test node functions/scripts/seed-test.mjs
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const project = process.env.GCLOUD_PROJECT ?? '';
if (!/-test$|^demo-/.test(project)) {
  console.error(`Refusing to seed "${project}": only Test or demo projects.`);
  process.exit(2);
}
initializeApp({ projectId: project });
const db = getFirestore();
// (The emulator needs no credentials over gRPC; REST would ask for real ones.)
db.settings({ preferRest: !process.env.FIRESTORE_EMULATOR_HOST });

const FIRST = [
  'Grace',
  'Joseph',
  'Mary',
  'Peter',
  'Ruth',
  'Daniel',
  'Esther',
  'John',
  'Naomi',
  'Samuel',
  'Lydia',
  'Paul',
];
const LAST = [
  'Banda',
  'Phiri',
  'Mwale',
  'Tembo',
  'Zulu',
  'Mulenga',
  'Chanda',
  'Bwalya',
  'Sakala',
  'Lungu',
  'Daka',
  'Ngoma',
];

const batch = db.batch();
for (let i = 0; i < 143; i++) {
  const id = `test-${String(i).padStart(3, '0')}`;
  batch.set(db.doc(`people/${id}`), {
    name: `${FIRST[i % 12]} ${LAST[Math.floor(i / 12) % 12]}`,
    kind: i % 15 === 14 ? 'visitor' : 'member',
    familyId: `test-fam-${Math.floor(i / 4)}`,
    phone: null,
    gender: i % 2 ? 'Male' : 'Female',
  });
}
batch.set(db.doc('config/meetings'), {
  meetings: [
    { name: 'Sabbath Service', slug: 'sabbath-service', days: [6] },
    { name: 'Midweek Service', slug: 'midweek-service', days: [3] },
    { name: 'Holy Communion', slug: 'holy-communion', days: [6], label: '1st' },
    { name: 'Test Meeting (any day)', slug: 'test-meeting', days: [] },
  ],
});
await batch.commit();
console.log(`Seeded ${project}: 143 test people and the meetings list.`);
