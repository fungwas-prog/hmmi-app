/** After a service, for the Elders: write the notes, thank those who came, check on those who missed. */
import { addDays } from './attendance.js';

export interface Attended {
  serviceId: string;
  meeting: string;
  personId: string;
  state: string;
}
/** Days after a service that its list stays on Home. */
export const AFTER_DAYS = 4;
export const afterSince = (today: string) => addDays(today, -AFTER_DAYS);

/** The last service in the days just gone: the best attended, when a day had more than one. */
export function lastAttended(
  rows: readonly Attended[],
  today: string,
): { id: string; date: string; name: string } | null {
  const count = new Map<string, { name: string; n: number }>();
  for (const r of rows) {
    const date = r.serviceId.slice(0, 10);
    if (r.state !== 'present' || date > today || date < afterSince(today)) continue;
    const c = count.get(r.serviceId) ?? { name: r.meeting, n: 0 };
    c.n++;
    count.set(r.serviceId, c);
  }
  const [id, c] =
    [...count].sort(([a, x], [b, y]) => b.slice(0, 10).localeCompare(a.slice(0, 10)) || y.n - x.n)[0] ?? [];
  return id && c ? { id, date: id.slice(0, 10), name: c.name } : null;
}

export interface AfterStep {
  key: 'notes' | 'came' | 'missed';
  text: string;
  done: boolean;
}
/** `sent`: who has had a message about this service. Only people with a number can be written to. */
export function afterSteps(
  marks: Readonly<Record<string, string>>,
  people: readonly { id: string; phone: boolean; member: boolean }[],
  sent: ReadonlySet<string>,
  notes: boolean,
): AfterStep[] {
  const step = (key: 'came' | 'missed', what: string, list: typeof people): AfterStep => {
    const reach = list.filter((p) => p.phone);
    const n = reach.filter((p) => sent.has(p.id)).length;
    return {
      key,
      done: n >= reach.length,
      text: `${what} (${reach.length ? `${n} of ${reach.length} sent` : list.length ? 'no phone numbers yet' : 'nobody'})`,
    };
  };
  return [
    { key: 'notes', text: notes ? 'Service notes written' : 'Write the service notes', done: notes },
    step(
      'came',
      'Thank those who came',
      people.filter((p) => marks[p.id] === 'present'),
    ),
    step(
      'missed',
      'Check on members who missed',
      people.filter((p) => p.member && missed(marks[p.id])),
    ),
  ];
}
/** Not there, and no reason given (someone marked away gave one). */
export const missed = (state: string | undefined) => state !== 'present' && state !== 'away';
