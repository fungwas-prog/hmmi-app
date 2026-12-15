/** Care requests (Version 55): prayer to the Elders, help to the Deacons, visits to the visitation team. */
import type { IconName } from './icons.js';
import { has, isCare, isElder, type Role } from './roles.js';

export type CareKind = 'prayer' | 'help' | 'visit';
export type CareStatus = 'open' | 'inprogress' | 'done';

export const CARE_KINDS: Record<CareKind, { icon: IconName; label: string; team: string }> = {
  prayer: { icon: 'care', label: 'Prayer request', team: 'Goes to the Elders' },
  help: { icon: 'help', label: 'Help (a practical need)', team: 'Goes to the Deacons' },
  visit: { icon: 'home', label: 'A visit', team: 'Goes to the visitation team' },
};

export const STATUS_LABEL: Record<CareStatus, string> = {
  open: 'Open',
  inprogress: 'In progress',
  done: 'Done',
};

export interface CareRequest {
  id: string;
  personId: string;
  name: string | null;
  kind: CareKind;
  body: string;
  private: boolean;
  by: string;
  createdAt: number;
  status: CareStatus;
  takenBy: string | null;
  takenName: string | null;
  doneNote: string | null;
}

/** The kinds of request this person's team handles (empty: they only see their own). */
export function kindsHandled(roles: readonly Role[]): CareKind[] {
  if (isElder(roles)) return ['prayer', 'help', 'visit'];
  const out: CareKind[] = [];
  if (isCare(roles)) out.push('prayer', 'help', 'visit');
  else if (has(roles, 'deacon')) out.push('help');
  return out;
}

export type CareFilter = 'open' | 'inprogress' | 'done' | 'all';
export const CARE_FILTERS: Record<CareFilter, (r: CareRequest) => boolean> = {
  open: (r) => r.status === 'open',
  inprogress: (r) => r.status === 'inprogress',
  done: (r) => r.status === 'done',
  all: () => true,
};
