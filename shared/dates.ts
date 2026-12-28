/**
 * How a date is written, the same on every screen. A date is kept as "2026-12-26"; these are
 * the only forms it is shown in:
 *
 *   day    26 Dec                  dayW    Sat, 26 Dec
 *   dayY   26 Dec 2026             dayWY   Sat, 26 Dec 2026
 *   long   Saturday 26 December    longY   Saturday 26 December 2026
 *   plain  26 December             month   December 2026
 */
const FORMS = {
  day: { day: 'numeric', month: 'short' },
  dayW: { weekday: 'short', day: 'numeric', month: 'short' },
  dayY: { day: 'numeric', month: 'short', year: 'numeric' },
  dayWY: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  longY: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  plain: { day: 'numeric', month: 'long' },
  month: { month: 'long', year: 'numeric' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;
export type DateForm = keyof typeof FORMS;

/** A date ("2026-12-26") written in one of the app's forms; '' when it is not a date. */
export function showDate(date: string | null | undefined, form: DateForm = 'day'): string {
  if (!date || !/^\d{4}-\d\d-\d\d/.test(date)) return '';
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { ...FORMS[form], timeZone: 'UTC' });
}
