/**
 * What an usher can do on Check-In. Every action goes through the sync
 * engine, so it works offline and is never lost silently.
 */
import type { SyncEngine } from '../../lib/sync/engine';
import type { AttendanceState, AwayReason, Meeting } from '../../../shared/attendance';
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
}

/**
 * Adds a member or visitor under an id made on the phone, so a check-in that
 * follows it offline uses the real id (Version 55, finding 3).
 */
export async function addPerson(sync: SyncEngine, p: NewPerson, checkInTo: Service | null) {
  const id = `${p.kind === 'visitor' ? 'v' : 'm'}-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const name = [p.first.trim(), p.last.trim()].filter(Boolean).join(' ');
  await sync.submit({
    path: `people/${id}`,
    data: { name, kind: p.kind, familyId: null, phone: p.phone.trim() || null, gender: p.gender },
    byFields: ['createdBy', 'updatedBy'],
    stamp: ['createdAt', 'updatedAt'],
    label: `Add ${p.kind} ${name}`,
  });
  if (checkInTo) await checkIn(sync, checkInTo, id, name);
  return { id, name };
}
