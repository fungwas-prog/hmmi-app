/**
 * Changing people and families. Only the fields that changed are written,
 * each change is added to the person's history (who, when, old, new), and
 * everything goes through the outbox, so it works offline.
 */
import type { SyncEngine } from '../../lib/sync/engine';
import type { RollEntry } from '../../lib/data/people.svelte';
import type { PersonDetails } from '../checkin/actions';
import { saveBirthday } from '../../lib/data/birthdays';
import type { FamilyRole } from '../../../shared/people';

type RollEdit = Pick<RollEntry, 'name' | 'kind' | 'status' | 'familyId' | 'familyRole' | 'phone' | 'gender'> & {
  knownAs?: string;
};

const ROLL_KEYS: (keyof RollEdit)[] = [
  'name',
  'knownAs',
  'kind',
  'status',
  'familyId',
  'familyRole',
  'phone',
  'gender',
];
const PROFILE_KEYS = [
  'middleName',
  'email',
  'address',
  'birthDate',
  'occupation',
  'employer',
  'qualifications',
  'comingFrom',
  'homeChurch',
  'staying',
  'baptized',
  'wantsBaptism',
] as const;

const norm = (v: unknown) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : (v ?? null));

function diff<T extends object>(before: T, after: T, keys: readonly (keyof T)[]) {
  const out: Partial<Record<keyof T, { from: unknown; to: unknown }>> = {};
  for (const k of keys) {
    const from = norm(before[k]);
    const to = norm(after[k]);
    if (from !== to) out[k] = { from, to };
  }
  return out;
}

async function record(sync: SyncEngine, personId: string, name: string, field: string, from: unknown, to: unknown) {
  // Portraits are too large for history: record only that it changed.
  const short = (v: unknown) => (typeof v === 'string' && v.startsWith('data:image') ? '(photo)' : v);
  await sync.submit({
    path: `people/${personId}/history/${crypto.randomUUID()}`,
    data: { field, from: short(from), to: short(to) },
    byFields: ['by'],
    stamp: ['at'],
    label: `Record change to ${field} for ${name}`,
  });
}

/** Saves a person's page. Returns how many fields changed. */
export async function savePerson(
  sync: SyncEngine,
  id: string,
  before: { roll: RollEdit; details: PersonDetails },
  after: { roll: RollEdit; details: PersonDetails },
): Promise<number> {
  const name = after.roll.name.trim();
  const rollChanges = diff(before.roll, after.roll, ROLL_KEYS);
  const profileChanges = diff(before.details, after.details, PROFILE_KEYS);
  const photoChanged = (before.details.portrait || '') !== (after.details.portrait || '');
  let count = 0;

  if (Object.keys(rollChanges).length) {
    const data: Record<string, unknown> = {};
    for (const [k, c] of Object.entries(rollChanges)) data[k] = c!.to;
    if ('name' in data) data.name = name;
    await sync.submit({
      path: `people/${id}`,
      data,
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Update ${name}`,
    });
  }
  if (Object.keys(profileChanges).length) {
    const data: Record<string, unknown> = {};
    for (const [k, c] of Object.entries(profileChanges))
      data[k] = k === 'email' && typeof c!.to === 'string' ? c!.to.toLowerCase() : c!.to;
    await sync.submit({
      path: `people/${id}/private/profile`,
      data,
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Update details for ${name}`,
    });
  }
  // Home shows birthdays (day and month only) from their own list.
  if ('birthDate' in profileChanges || ('name' in rollChanges && after.details.birthDate))
    await saveBirthday(sync, id, name, after.details.birthDate || null);
  if (photoChanged && after.details.portrait) {
    await sync.submit({
      path: `people/${id}/photo/portrait`,
      data: { dataUrl: after.details.portrait },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Update portrait of ${name}`,
    });
  }

  for (const [k, c] of [...Object.entries(rollChanges), ...Object.entries(profileChanges)]) {
    await record(sync, id, name, k, c!.from, c!.to);
    count++;
  }
  if (photoChanged) {
    await record(sync, id, name, 'portrait', before.details.portrait || null, after.details.portrait || null);
    count++;
  }
  return count;
}

/** Fills in one person's phone number (Check-In, Phone numbers missing), with history. */
export async function setPhone(
  sync: SyncEngine,
  person: { id: string; name: string; phone: string | null },
  phone: string,
) {
  await sync.submit({
    path: `people/${person.id}`,
    data: { phone },
    merge: true,
    byFields: ['updatedBy'],
    stamp: ['updatedAt'],
    label: `Phone number for ${person.name}`,
  });
  await record(sync, person.id, person.name, 'phone', person.phone, phone);
}

/** Creates a family; its id is made on the phone so members can join it offline. */
export async function createFamily(sync: SyncEngine, name: string): Promise<string> {
  const id = `f-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
  await sync.submit({
    path: `families/${id}`,
    data: { name: name.trim() },
    byFields: ['createdBy', 'updatedBy'],
    stamp: ['createdAt', 'updatedAt'],
    label: `Create the ${name.trim()}`,
  });
  return id;
}

export async function renameFamily(sync: SyncEngine, id: string, name: string) {
  await sync.submit({
    path: `families/${id}`,
    data: { name: name.trim() },
    merge: true,
    byFields: ['updatedBy'],
    stamp: ['updatedAt'],
    label: `Rename family to ${name.trim()}`,
  });
}

/** Puts a person in a family (or takes them out with familyId null). */
export async function setFamily(
  sync: SyncEngine,
  person: RollEntry,
  familyId: string | null,
  familyRole: FamilyRole | null,
) {
  await savePerson(
    sync,
    person.id,
    { roll: person, details: blank },
    { roll: { ...person, familyId, familyRole: familyId ? familyRole : null }, details: blank },
  );
}

const blank: PersonDetails = {
  middleName: '',
  email: '',
  address: '',
  birthDate: '',
  occupation: '',
  employer: '',
  qualifications: '',
  comingFrom: '',
  homeChurch: '',
  staying: null,
  baptized: null,
  wantsBaptism: false,
  portrait: '',
};

/** Sets family-tree links on one person (father, mother, spouses), with history. */
export async function setLinks(
  sync: SyncEngine,
  person: RollEntry,
  change: { fatherId?: string | null; motherId?: string | null; spouseIds?: string[] },
) {
  const data: Record<string, unknown> = {};
  for (const [k, to] of Object.entries(change)) {
    const from = person[k as 'fatherId' | 'motherId' | 'spouseIds'];
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue;
    data[k] = to;
    await record(sync, person.id, person.name, k, from, to);
  }
  if (!Object.keys(data).length) return;
  await sync.submit({
    path: `people/${person.id}`,
    data,
    merge: true,
    byFields: ['updatedBy'],
    stamp: ['updatedAt'],
    label: `Family tree: ${person.name}`,
  });
}
