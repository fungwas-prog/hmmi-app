import { serviceNear, serviceOn } from '../../../shared/attendance';

/** Small choices the Treasurer makes again and again, kept on this phone (as in Version 55). */
const KEY = 'hmmi:finance';

interface Remembered {
  fund?: string;
  method?: string;
  by?: string;
  /** Funds usually given as a whole family (often tithes). */
  familyFunds?: string[];
}

export function recall(): Remembered {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Remembered;
  } catch {
    return {};
  }
}

export function remember(change: Remembered) {
  localStorage.setItem(KEY, JSON.stringify({ ...recall(), ...change }));
}

/** The service held on this day (or the last one before it), as the default for a new entry. */
export function serviceFor(meetings: { name: string; days: number[]; label?: string }[], date: string): string {
  return (serviceOn(meetings, date) ?? serviceNear(meetings, date, -1)?.meeting ?? meetings[0])?.name ?? '';
}
