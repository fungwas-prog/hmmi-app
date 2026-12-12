/**
 * Auto DJ (Version 55): after a hymn ends, the next one is chosen from what this person
 * likes: favourites, 👍, hymns played to the end, and hymns on the same topics, with a
 * thread from one hymn to the next and some discovery. 👎, hymns heard in the last two
 * hours, and the same hymn in the other book are left out. Kept with the account.
 */
import type { Entry } from './hymns.js';

export type DjBook = 'mix' | 'cis' | 'sdah' | 'same';

export interface DjPrefs {
  /** Hymn (internal number) → 1 liked, −1 not for me. */
  like: Record<string, number>;
  /** Hymn → [played to the end, stopped early, last heard (minutes since 1970)]. */
  heard: Record<string, [number, number, number]>;
}

export const EMPTY_PREFS: DjPrefs = { like: {}, heard: {} };

const topics = (e: Entry) => e.topics.map((t) => t.split(':')[0]!.trim()).filter(Boolean);

/** Records a hymn heard: to the end (or nearly) counts for it; stopped early counts against. */
export function heard(p: DjPrefs, n: number, fraction: number, nowMs: number): DjPrefs {
  const r: [number, number, number] = [...(p.heard[n] ?? [0, 0, 0])];
  if (fraction >= 0.8) r[0]++;
  else if (fraction < 0.35) r[1]++;
  r[2] = Math.round(nowMs / 60000);
  return { ...p, heard: { ...p.heard, [n]: r } };
}

/** 👍 / 👎: the same choice again clears it. */
export function like(p: DjPrefs, n: number, v: 1 | -1): DjPrefs {
  const L = { ...p.like };
  if (L[n] === v) delete L[n];
  else L[n] = v;
  return { ...p, like: L };
}

/** The next hymn for Auto DJ, or null. `entries` are those that can play (have words and a tune). */
export function pick(
  entries: Entry[],
  cur: Entry | null,
  p: DjPrefs,
  favourites: Set<number>,
  book: DjBook,
  recent: number[],
  nowMs: number,
  random: () => number = Math.random,
): Entry | null {
  const now = Math.round(nowMs / 60000);
  const inBook = (e: Entry) =>
    book === 'mix'
      ? e.book !== '1908'
      : book === 'cis'
        ? e.book === 'z'
        : book === 'sdah'
          ? e.book === 'sdah'
          : e.book === (cur?.book ?? 'z');
  // What this person leans towards: topics of hymns they like, favour or play to the end.
  const score = (n: number) =>
    (favourites.has(n) ? 3 : 0) + (p.like[n] ?? 0) * 3 + Math.min(4, p.heard[n]?.[0] ?? 0) - (p.heard[n]?.[1] ?? 0);
  const tw: Record<string, number> = {};
  for (const e of entries) {
    const s = score(e.hymn.n);
    if (s) for (const t of topics(e)) tw[t] = (tw[t] ?? 0) + s;
  }
  const tmax = Math.max(1, ...Object.values(tw).map(Math.abs));
  const curTopics = cur ? topics(cur) : [];
  // The same hymn in the other book (an SDA hymn's matching Christ in Song number, or the reverse).
  const twin = (e: Entry) => !!cur && (e.hymn.n === cur.hymn.m || (e.hymn.m !== undefined && e.hymn.m === cur.hymn.n));
  const C: [number, Entry][] = [];
  for (const e of entries) {
    const n = e.hymn.n;
    if (cur && n === cur.hymn.n) continue;
    if (twin(e) || !inBook(e) || (p.like[n] ?? 0) < 0) continue;
    const r = p.heard[n] ?? [0, 0, 0];
    if (recent.includes(n) || (r[2] && now - r[2] < 120)) continue;
    let sc = (favourites.has(n) ? 3 : 0) + ((p.like[n] ?? 0) > 0 ? 3 : 0) + Math.min(3, r[0] * 0.6) - r[1] * 1.2;
    const tp = topics(e);
    if (tp.length) sc += (3 * tp.reduce((a, t) => a + (tw[t] ?? 0), 0)) / tmax / tp.length;
    if (tp.some((t) => curTopics.includes(t))) sc += 0.8; // a thread from one hymn to the next
    sc += random() * 2.2; // and some discovery
    C.push([sc, e]);
  }
  if (!C.length) return null;
  C.sort((a, b) => b[0] - a[0]);
  const top = C.slice(0, 8);
  const w = top.map((x) => Math.exp(x[0] - top[0]![0]));
  let r = random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < top.length; i++) {
    r -= w[i]!;
    if (r <= 0) return top[i]![1];
  }
  return top[0]![1];
}
