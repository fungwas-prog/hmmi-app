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
    .map((c) => {
      const lead = named(c)[0]?.name ?? '';
      // A duty that only says again what the team is ("Usher" under "Ushers on duty") is left out.
      const says = (duty: unknown) => {
        const d = String(duty ?? '').trim();
        return d && !c.title.toLowerCase().includes(d.toLowerCase()) ? d : '';
      };
      // Everyone serving: those on the team's own card after whoever is in charge, then its
      // person cards; nobody twice.
      const all = [
        ...named(c)
          .slice(1)
          .map((p) => ({ name: p.name, extra: '' })),
        ...tree
          .kids(c.id)
          .map((k) => tree.byId.get(k)!)
          .filter((m) => m.type === 'person')
          .map((m) => ({
            name: m.title,
            extra: [says(m.d.duty), span(m.d.shiftStart, m.d.shiftEnd)].filter(Boolean).join(', '),
          })),
      ];
      const seen = new Set([lead.trim().toLowerCase()]);
      const members = all.filter((m) => {
        const k = m.name.trim().toLowerCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      return { title: c.title, lead, members };
    });
  return {
    items: items.map(({ ix: _ix, ...i }) => i),
    teams,
    total: items.reduce((a, i) => a + i.mins, 0),
  };
}

// ---- A programme typed as lines ("19:00 - 20:00 Opening remarks - Br. Phiri") ---------------------

export interface TypedItem {
  title: string;
  /** "HH:MM", or '' where the line does not say. */
  start: string;
  end: string;
  mins: number;
  /** Who leads it, then who helps, as typed. */
  names: string[];
}

const CLOCK = String.raw`(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|hrs?)?`;
function clockOf(h: string, m: string | undefined, half: string | undefined): string {
  let hh = +h;
  const mm = m ? +m : 0;
  const ap = (half ?? '').toLowerCase();
  if (ap === 'pm' && hh < 12) hh += 12;
  if (ap === 'am' && hh === 12) hh = 0;
  if (hh > 23 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Reads a programme typed or pasted as lines, one item a line, the way it is written on paper:
 *
 *   19:00 - 20:00 Opening remarks - Br. Phiri
 *   Praise and worship until 23:10 - Ruth, Prudence
 *   Testimonies (20 min)
 *
 * A line may give a start and an end, a start alone (at its beginning), an end alone ("until
 * 23:10", "to 23:10"), or minutes. Names come after the last " - " or " by ". Numbering and
 * bullets at the start of a line are dropped. A line with no name left is passed over.
 */
export function parseProgramme(text: string): TypedItem[] {
  const out: TypedItem[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw
      .replace(/[–—]/g, '-')
      .replace(/^\s*(?:[-*•·]|\d{1,2}[.)](?!\d))\s*/, '')
      .trim();
    if (!line) continue;
    let start = '';
    let end = '';
    let mins = 0;
    // "(20 min)", "20 minutes", "1 h 30"
    line = line.replace(/\(?\b(?:(\d{1,2})\s*h(?:ours?|rs?)?\s*)?(\d{1,3})\s*min(?:ute)?s?\b\.?\)?/i, (_, h, m) => {
      mins = (h ? +h * 60 : 0) + +m;
      return ' ';
    });
    // "19:00 - 20:00", "7pm to 8pm"
    const range = new RegExp(String.raw`\b${CLOCK}\s*(?:-|to|till|until)\s*${CLOCK}(?=\s|$|[),.;:-])`, 'i');
    const r = range.exec(line);
    const timed = (m: RegExpExecArray, at: number) => !!m[at + 1] || !!m[at + 2];
    if (r && (timed(r, 1) || timed(r, 4))) {
      start = clockOf(r[1]!, r[2], r[3] || (/^(am|pm)$/i.test(r[6] ?? '') && !r[2] ? r[6] : undefined));
      end = clockOf(r[4]!, r[5], r[6]);
      if (start && end) line = `${line.slice(0, r.index)} ${line.slice(r.index + r[0].length)}`;
      else start = end = '';
    }
    if (!end) {
      // "until 23:10", "ends 23:10", "to 23:10"
      const u = new RegExp(String.raw`(?:\b(?:until|till|to|ends?(?:\s+at)?)|-)\s*${CLOCK}(?=\s|$|[),.;:-])`, 'i').exec(
        line,
      );
      if (u && (u[2] || u[3])) {
        const t = clockOf(u[1]!, u[2], u[3]);
        if (t) {
          end = t;
          line = `${line.slice(0, u.index)} ${line.slice(u.index + u[0].length)}`;
        }
      }
    }
    if (!start) {
      // A time the line begins with: when it starts.
      const s = new RegExp(String.raw`^\s*(?:at\s+)?${CLOCK}(?=\s|$|[),.;:-])`, 'i').exec(line);
      if (s && (s[2] || s[3])) {
        const t = clockOf(s[1]!, s[2], s[3]);
        if (t) {
          start = t;
          line = line.slice(s[0].length);
        }
      }
    }
    line = line.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '').replace(/\s+/g, ' ');
    // Who: after the last " - " or " by ".
    let names: string[] = [];
    const cut = Math.max(line.lastIndexOf(' - '), line.toLowerCase().lastIndexOf(' by '));
    if (cut > 0) {
      const who = line.slice(cut).replace(/^\s*(?:-|by)\s*/i, '');
      names = who
        .split(/\s*(?:,|;|&|\/|\band\b)\s*/i)
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(0, 8);
      line = line.slice(0, cut).trim();
    }
    const title = line.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, '').slice(0, 200);
    if (!title) continue;
    out.push({ title, start, end, mins: start && end ? 0 : mins, names });
  }
  return out.slice(0, 60);
}

/**
 * The times typed items would have, each starting where the one before ends (the first at the
 * event's own start), as the programme will show them.
 */
export function typedTimes(items: readonly TypedItem[], hours: { start: string | null; end: string | null }) {
  const cards = items.map((it, i) => ({ id: String(i), time: it.start || null, d: { end: it.end, mins: it.mins } }));
  const at = programTimes(cards as unknown as Card[], hours);
  return items.map((_, i) => at.get(String(i)) ?? { start: '', end: '' });
}
