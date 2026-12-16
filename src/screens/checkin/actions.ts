/**
 * What an usher can do on Check-In. Every action goes through the sync
 * engine, so it works offline and is never lost silently.
 */
import type { SyncEngine } from '../../lib/sync/engine';
import type { AttendanceState, AwayReason, Meeting } from '../../../shared/attendance';
import { saveBirthday } from '../../lib/data/birthdays';
import { attendanceId } from '../../../shared/attendance';

export interface Service {
  id: string;
  date: string;
  meeting: Meeting;
}

function setState(
  sync: SyncEngine,
  svc: Service,
  personId: string,
  name: string,
  state: AttendanceState,
  label: string,
  reason: AwayReason | null = null,
  note: string | null = null,
) {
  return sync.submit({
    path: `attendance/${attendanceId(svc.id, personId)}`,
    data: {
      serviceId: svc.id,
      serviceDate: svc.date,
      meeting: svc.meeting.name,
      personId,
      state,
      reason,
      note: note?.trim() ? note.trim().slice(0, 200) : null,
    },
    byFields: ['by'],
    stamp: ['updatedAt'],
    referTo: 'conflicts',
    label: `${label} ${name}`,
  });
}

export const checkIn = (sync: SyncEngine, svc: Service, id: string, name: string) =>
  setState(sync, svc, id, name, 'present', 'Check in');

export const undoCheckIn = (sync: SyncEngine, svc: Service, id: string, name: string) =>
  setState(sync, svc, id, name, 'absent', 'Undo check-in for');

export const markAway = (sync: SyncEngine, svc: Service, id: string, name: string, reason: AwayReason, note: string) =>
  setState(sync, svc, id, name, 'away', `Mark away (${reason})`, reason, note);

export const clearAway = (sync: SyncEngine, svc: Service, id: string, name: string) =>
  setState(sync, svc, id, name, 'absent', 'Clear away for');

export interface NewPerson {
  kind: 'member' | 'visitor';
  first: string;
  last: string;
  gender: 'Male' | 'Female' | null;
  phone: string;
  /** How the church addresses them (Bana Ruth, Sr Mirriam), beside their own name. */
  knownAs?: string;
}

/** Optional details from "More details". Only Elders (and the person) can read them back. */
export interface PersonDetails {
  middleName: string;
  email: string;
  address: string;
  birthDate: string;
  occupation: string;
  /** Who they work for (optional). */
  employer: string;
  /** Qualifications: certificates, diplomas, degrees, trades (optional). */
  qualifications: string;
  comingFrom: string;
  homeChurch: string;
  staying: 'visiting' | 'staying' | 'unsure' | null;
  baptized: 'yes' | 'no' | 'unsure' | null;
  wantsBaptism: boolean;
  /** A JPEG data URL from resizePortrait(), or ''. */
  portrait: string;
}

/** Requests passed on to the care team. */
export interface PersonRequests {
  prayer: string;
  prayerConfidential: boolean;
  help: string;
  visit: boolean;
  visitNote: string;
}

export const emptyDetails = (): PersonDetails => ({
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
});

export const emptyRequests = (): PersonRequests => ({
  prayer: '',
  prayerConfidential: false,
  help: '',
  visit: false,
  visitNote: '',
});

const clean = (v: string) => (v.trim() ? v.trim() : null);

/**
 * Adds a member or visitor under an id made on the phone, so everything that
 * follows it offline (details, requests, check-in) uses the real id
 * (Version 55, finding 3).
 */
export async function addPerson(
  sync: SyncEngine,
  p: NewPerson,
  checkInTo: Service | null,
  details: PersonDetails = emptyDetails(),
  requests: PersonRequests = emptyRequests(),
) {
  const id = `${p.kind === 'visitor' ? 'v' : 'm'}-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const known = p.knownAs?.trim().slice(0, 80) || null;
  // Their own name; if the usher knows only how they are addressed, that for now (Names to check lists it).
  const name = [p.first.trim(), p.last.trim()].filter(Boolean).join(' ') || known || '';
  await sync.submit({
    path: `people/${id}`,
    data: {
      name,
      kind: p.kind,
      familyId: null,
      phone: clean(p.phone),
      gender: p.gender,
      ...(known && known !== name ? { knownAs: known } : {}),
    },
    byFields: ['createdBy', 'updatedBy'],
    stamp: ['createdAt', 'updatedAt'],
    label: `Add ${p.kind} ${name}`,
  });

  const profile = {
    middleName: clean(details.middleName),
    email: clean(details.email)?.toLowerCase() ?? null,
    address: clean(details.address),
    birthDate: clean(details.birthDate),
    occupation: clean(details.occupation),
    employer: clean(details.employer),
    qualifications: clean(details.qualifications),
    comingFrom: clean(details.comingFrom),
    homeChurch: clean(details.homeChurch),
    staying: details.staying,
    baptized: details.baptized,
    wantsBaptism: details.baptized === 'yes' ? null : details.wantsBaptism || null,
  };
  if (Object.values(profile).some((v) => v !== null)) {
    await sync.submit({
      path: `people/${id}/private/profile`,
      data: profile,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Save details for ${name}`,
    });
  }

  await saveBirthday(sync, id, name, clean(details.birthDate));

  if (details.portrait) {
    await sync.submit({
      path: `people/${id}/photo/portrait`,
      data: { dataUrl: details.portrait },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Save portrait of ${name}`,
    });
  }

  const asks: { kind: 'prayer' | 'help' | 'visit'; body: string; private: boolean }[] = [];
  if (requests.prayer.trim())
    asks.push({ kind: 'prayer', body: requests.prayer.trim(), private: requests.prayerConfidential });
  if (requests.help.trim()) asks.push({ kind: 'help', body: requests.help.trim(), private: false });
  if (requests.visit)
    asks.push({ kind: 'visit', body: requests.visitNote.trim() || 'Would like a visit', private: false });
  for (const a of asks) {
    await sync.submit({
      path: `careRequests/${crypto.randomUUID()}`,
      data: { personId: id, name: name.slice(0, 120), kind: a.kind, body: a.body.slice(0, 2000), private: a.private },
      byFields: ['by'],
      stamp: ['createdAt'],
      label: `Pass on ${a.kind} request from ${name}`,
    });
  }

  if (checkInTo) await checkIn(sync, checkInTo, id, name);
  return { id, name, requests: asks.length };
}

/** Shrinks a photo to a portrait of at most 480 px, as a JPEG data URL (about 40 KB). */
export async function resizePortrait(file: File, max = 480): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.8, 0.65, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < 190_000) return url;
  }
  throw new Error('This photo is too large. Try another one.');
}
