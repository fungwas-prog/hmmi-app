import { serviceNear, serviceOn, takesAttendance } from '../../../shared/attendance';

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
export function serviceFor(
  all: { name: string; days: number[]; label?: string; attendance?: boolean }[],
  date: string,
): string {
  // Money is given at a gathering: a radio programme that day is not the service.
  const meetings = all.filter(takesAttendance);
  return (serviceOn(meetings, date) ?? serviceNear(meetings, date, -1)?.meeting ?? all[0])?.name ?? '';
}
