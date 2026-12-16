/**
 * Merging a duplicate into the record to keep. Nothing is deleted: the
 * duplicate is marked mergedInto and disappears from lists, its attendance
 * is copied to the kept record, and empty details are filled from it. Each
 * change is recorded in history.
 */
import { collection, getDocs, query, where, type Firestore } from 'firebase/firestore';
import type { SyncEngine } from '../../lib/sync/engine';
import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
import type { PersonDetails } from '../checkin/actions';
import { pairKey } from '../../../shared/duplicates';
import { attendanceId } from '../../../shared/attendance';
import { savePerson } from './actions';

export async function dismissPair(sync: SyncEngine, a: string, b: string) {
  await sync.submit({
    path: `mergeDismissed/${pairKey(a, b)}`,
    data: { a, b },
    byFields: ['by'],
    stamp: ['at'],
    label: 'Mark two people as different',
  });
}

const empty = (v: unknown) => v === null || v === undefined || v === '' || v === false;

export async function mergePeople(
  sync: SyncEngine,
  db: Firestore,
  data: PeopleData,
  keep: RollEntry,
  dup: RollEntry,
  // Elders copy the duplicate's attendance across. Ushers can only write attendance near a
  // service's day, so for them it stays where it is: the Register, Check-In and Visits
  // count a merged record's attendance for the one it joined.
  copyAttendance = true,
): Promise<{ attendance: number; details: number }> {
  // 1. Fill the kept record's empty roll fields and details from the duplicate.
  const [keepDetails, dupDetails] = await Promise.all([data.details(keep.id), data.details(dup.id)]);
  const roll = { ...keep };
  for (const k of ['phone', 'gender'] as const) if (empty(roll[k]) && !empty(dup[k])) (roll[k] as unknown) = dup[k];
  if (!roll.familyId && dup.familyId) {
    roll.familyId = dup.familyId;
    roll.familyRole = dup.familyRole;
  }
  const details: PersonDetails = { ...keepDetails };
  for (const k of Object.keys(details) as (keyof PersonDetails)[])
    if (empty(details[k]) && !empty(dupDetails[k])) (details[k] as unknown) = dupDetails[k];
  const filled = await savePerson(sync, keep.id, { roll: keep, details: keepDetails }, { roll, details });

  // 2. Copy attendance: the duplicate's record wins where the kept one has none, or was not present.
  const [dupMarks, keepMarks] = copyAttendance
    ? await Promise.all(
        [dup.id, keep.id].map((id) => getDocs(query(collection(db, 'attendance'), where('personId', '==', id)))),
      )
    : [{ docs: [] }, { docs: [] }];
  const kept = new Map(keepMarks.docs.map((d) => [d.get('serviceId') as string, d.get('state') as string]));
  let copied = 0;
  for (const d of dupMarks.docs) {
    const svc = d.get('serviceId') as string;
    const mine = kept.get(svc);
    if (mine && (mine === 'present' || d.get('state') !== 'present')) continue;
    await sync.submit({
      path: `attendance/${attendanceId(svc, keep.id)}`,
      data: {
        serviceId: svc,
        serviceDate: d.get('serviceDate'),
        meeting: d.get('meeting'),
        personId: keep.id,
        state: d.get('state'),
        reason: d.get('reason') ?? null,
        note: d.get('note') ?? null,
      },
      byFields: ['by'],
      stamp: ['updatedAt'],
      label: `Copy attendance from ${dup.name} to ${keep.name}`,
    });
    copied++;
  }

  // 3. Mark the duplicate as merged (it then disappears from lists), with a history entry.
  await sync.submit({
    path: `people/${dup.id}`,
    data: { mergedInto: keep.id },
    merge: true,
    byFields: ['updatedBy'],
    stamp: ['updatedAt'],
    label: `Merge ${dup.name} into ${keep.name}`,
  });
  await sync.submit({
    path: `people/${dup.id}/history/${crypto.randomUUID()}`,
    data: { field: 'mergedInto', from: null, to: keep.id },
    byFields: ['by'],
    stamp: ['at'],
    label: `Record merge of ${dup.name}`,
  });
  return { attendance: copied, details: filled };
}
