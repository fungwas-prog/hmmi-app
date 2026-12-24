/** The programme for the day: its items in time order, their times and lengths. Part of the Planner (see shared/cards.ts). */
import { type Card, num } from './model.js';
import { span } from './sort.js';
import { named, Tree } from './tree.js';

export const minutesOf = (t: unknown): number | null => {
  const m = /^(\d\d):(\d\d)$/.exec(String(t ?? ''));
  return m ? +m[1]! * 60 + +m[2]! : null;
};
export function addMinutes(t: string, m: number): string {
  const s = minutesOf(t);
  if (s === null) return '';
  const x = (((s + Math.round(m)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}
/** An item's minutes: from its start and end, or as set. */
export function duration(c: Pick<Card, 'time' | 'd'>): number {
  const a = minutesOf(c.time);
  const b = minutesOf(c.d.end);
  if (a !== null && b !== null) return (b - a + 1440) % 1440;
  return num(c.d.mins);
}
/** Start and end of items listed in order (see Tree.times). A gap is left where nothing says. */
export function programTimes(
  items: readonly Card[],
  hours: { start: string | null; end: string | null },
): Map<string, { start: string; end: string }> {
  const at = items.map((c, i) => ({
    id: c.id,
    start: c.time || (i === 0 ? (hours.start ?? '') : ''),
    end: String(c.d.end ?? ''),
    mins: num(c.d.mins),
  }));
  const close = (x: (typeof at)[number]) => {
    if (!x.end && x.start && x.mins) x.end = addMinutes(x.start, x.mins);
  };
  at.forEach((x, i) => {
    if (!x.start && i) x.start = at[i - 1]!.end;
    close(x);
  });
  const starts = at.map((x) => minutesOf(x.start));
  // An overnight programme runs on past midnight.
  const night = starts.some((s) => s !== null && s >= 1080) && starts.some((s) => s !== null && s < 360);
  const place = (t: string) => {
    const m = minutesOf(t)!;
    return night && m < 720 ? m + 1440 : m;
  };
  at.forEach((x, i) => {
    if (x.end || !x.start) return;
    // The item written after it has no start: when this one ends cannot be told.
    if (at[i + 1] && !at[i + 1]!.start) return;
    const next = at
      .filter((y) => y.start && place(y.start) > place(x.start))
      .sort((a, b) => place(a.start) - place(b.start))[0];
    x.end = next?.start ?? (hours.end && hours.end !== x.start ? hours.end : '');
  });
  return new Map(at.map((x) => [x.id, { start: x.start, end: x.end }]));
}
export const hoursMinutes = (m: number) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
};
export interface ProgramItem {
  id: string;
  title: string;
  time: string;
  mins: number;
  start: number | null;
  by: string;
  subs: string[];
  done: boolean;
  doneAt: string;
  note: string;
  started: number;
  /** How long it really took on the night, in minutes (0 when not timed). */
  took: number;
}
/** The plan's program items in time order (an overnight program runs on past midnight). */
export function program(tree: Tree): {
  items: ProgramItem[];
  teams: { title: string; lead: string; members: { name: string; extra: string }[] }[];
  total: number;
} {
  const order = tree.walk();
  const items = order
    .map((id, ix) => [tree.byId.get(id)!, ix] as const)
    .filter(([c]) => c.type === 'program')
    .map(([c, ix]) => {
      const P = named(c);
      const subs: string[] = [];
      if (P.length > 1)
        subs.push(
          `With ${P.slice(1)
            .map((p) => p.name)
            .join(', ')}`,
        );
      if (c.d.guest) subs.push(`Guest: ${c.d.guest}`);
      if (c.d.translator) subs.push(`Translation${c.d.language ? `: ${c.d.language}` : ''}`);
      if (c.d.standIn) subs.push(`Stand-in: ${c.d.standIn}`);
      const { start, end } = tree.times(c);
      return {
        ix,
        id: c.id,
        title: c.title,
        time: start ? (end ? `${start} – ${end}` : start) : '',
        mins: duration({ time: start, d: { end, mins: c.d.mins } }),
        start: minutesOf(start),
        by: P[0]?.name ?? '',
        subs,
        done: c.done,
        doneAt: c.doneTime ?? '',
        note: String(c.d.runNote ?? ''),
        started: num(c.d.startedAt),
        took: num(c.d.took),
      };
    });
  const night =
    items.some((i) => i.start !== null && i.start >= 1080) && items.some((i) => i.start !== null && i.start < 360);
  const key = (i: (typeof items)[number]) =>
    i.start === null ? 1e9 : night && i.start < 720 ? i.start + 1440 : i.start;
  items.sort((a, b) => key(a) - key(b) || a.ix - b.ix);
  const teams = order
    .map((id) => tree.byId.get(id)!)
    .filter((c) => c.type !== 'person' && tree.kids(c.id).some((k) => tree.byId.get(k)!.type === 'person'))
    .map((c) => ({
      title: c.title,
      lead: named(c)[0]?.name ?? '',
      members: tree
        .kids(c.id)
        .map((k) => tree.byId.get(k)!)
        .filter((m) => m.type === 'person')
        .map((m) => ({
          name: m.title,
          extra: [m.d.duty, span(m.d.shiftStart, m.d.shiftEnd)].filter(Boolean).join(', '),
        })),
    }));
  return {
    items: items.map(({ ix: _ix, ...i }) => i),
    teams,
    total: items.reduce((a, i) => a + i.mins, 0),
  };
}
