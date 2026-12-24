/**
 * Hymns, in Version 55's format (see content/hymns/*.json).
 *
 * Three ways to number them, as in Version 55:
 *  - 'z'    "Our hymn book": the 300-hymn Christ in Song pew book (field z)
 *  - '1908' the full 1908 Christ in Song (field n, under 1000)
 *  - 'sdah' the SDA Hymnal 1985 (field sd)
 */

export interface Verse {
  n?: number;
  l: string[];
  r?: string[];
}

export interface HymnRecord {
  /** Internal id: 1908 number for Christ in Song; 2000 + number for SDA Hymnal. */
  n: number;
  /** Number in the 300-hymn pew book. */
  z?: number;
  /** Pew-book title and verses, where they differ from the 1908 edition. */
  zt?: string;
  zv?: Verse[];
  /** SDA Hymnal number. */
  sd?: number;
  /** Matching 1908 Christ in Song number (SDA hymns). */
  m?: number;
  t: string;
  v: Verse[];
  r?: string[];
  r2?: string[];
  /** Words by, music by, key, scripture. */
  a?: string;
  c?: string;
  k?: string;
  s?: string;
  /** Topics: "Topic: sub; Topic2". */
  g?: string;
  /** First line, for hymns whose words are not in the app. */
  f?: string;
  /** 1 = words still under copyright. */
  cr?: number;
}

export type Book = 'z' | '1908' | 'sdah';

export const BOOK_LABEL: Record<Book, string> = {
  z: 'Our hymn book (300)',
  '1908': 'Full 1908 edition (949)',
  sdah: 'SDA Hymnal (695)',
};
export const BOOK_TAG: Record<Book, string> = { z: 'CIS', '1908': '1908', sdah: 'SDAH' };

export interface Hymnal {
  cis: HymnRecord[];
  sdah: HymnRecord[];
}

/** A hymn as shown in one book: its number there, title and verses. */
export interface Entry {
  book: Book;
  num: number;
  key: string;
  hymn: HymnRecord;
  title: string;
  verses: Verse[];
  /** Lower-case title and first line, and all words, for search. */
  first: string;
  words: string;
  topics: string[];
}

const lower = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, '');

export function topicsOf(h: HymnRecord): string[] {
  return (h.g ?? '')
    .split(';')
    .map((t) => t.split(':')[0]!.trim())
    .filter(Boolean);
}

function entry(
  book: Book,
  num: number,
  hymn: HymnRecord,
  title: string,
  verses: Verse[],
  topics = topicsOf(hymn),
): Entry {
  const lines = verses.flatMap((v) => [...v.l, ...(v.r ?? [])]).concat(hymn.r ?? []);
  return {
    book,
    num,
    key: `${book}:${num}`,
    hymn,
    // (The church's file marks second settings of a title with "_1": not part of the name.)
    title: title.replace(/(_\d+)+$/, ''),
    verses,
    first: lower(`${title} ${verses[0]?.l[0] ?? hymn.f ?? ''}`),
    words: lower(lines.join(' ')),
    topics,
  };
}

/** Every hymn of one book, by number. */
export function bookEntries(h: Hymnal, book: Book): Entry[] {
  if (book === 'sdah') {
    // The SDA Hymnal has no topics of its own here: a hymn shares the topics of its
    // Christ in Song twin, where there is one.
    const twin = new Map(h.cis.map((x) => [x.n, x]));
    return h.sdah
      .filter((x) => x.sd)
      .map((x) => entry('sdah', x.sd!, x, x.t, x.v, x.m && twin.has(x.m) ? topicsOf(twin.get(x.m)!) : topicsOf(x)));
  }
  if (book === 'z')
    return h.cis
      .filter((x) => x.z)
      .map((x) => entry('z', x.z!, x, x.zt ?? x.t, x.zv ?? x.v))
      .sort((a, b) => a.num - b.num);
  return h.cis.filter((x) => x.n < 1000).map((x) => entry('1908', x.n, x, x.t, x.v));
}

/**
 * Search as in Version 55: an exact number first, then title or first-line
 * matches, then matches anywhere in the words.
 */
export function search(entries: Entry[], query: string, max = 120): { results: Entry[]; total: number } {
  const q = query.trim();
  if (!q) return { results: entries.slice(0, max), total: entries.length };
  const num = /^\d+$/.test(q) ? Number(q) : null;
  const needle = lower(q);
  const exact = num === null ? [] : entries.filter((e) => e.num === num);
  const byTitle = entries.filter((e) => !exact.includes(e) && e.first.includes(needle));
  const byWords = entries.filter((e) => !exact.includes(e) && !byTitle.includes(e) && e.words.includes(needle));
  const all = [...exact, ...byTitle, ...byWords];
  return { results: all.slice(0, max), total: all.length };
}

/** Topics with how many hymns each has, most first. */
export function topicCounts(entries: Entry[]): { topic: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of new Set(e.topics)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([topic, count]) => ({ topic, count })).sort((a, b) => a.topic.localeCompare(b.topic));
}

/**
 * The stanzas to show, in order. With repeat on, the refrain follows every
 * verse; otherwise it follows the first verse only (as in the printed book).
 */
export function stanzas(e: Entry, repeatRefrain: boolean): { label: string; lines: string[] }[] {
  const out: { label: string; lines: string[] }[] = [];
  const refrain = e.hymn.r;
  e.verses.forEach((v, i) => {
    out.push({ label: String(v.n ?? i + 1), lines: v.l });
    const r = v.r ?? (refrain && (repeatRefrain || i === 0) ? refrain : undefined);
    if (r?.length) out.push({ label: 'Refrain', lines: r });
  });
  if (e.hymn.r2?.length) out.push({ label: 'Chorus 2', lines: e.hymn.r2 });
  return out;
}

/** Tune files the church has, as listed in the content manifest. */
export interface TuneList {
  cis: number[];
  sdah: number[];
  /** Tunes Elders uploaded in Version 55, by 1908 Christ in Song number. */
  elder?: number[];
}

/**
 * Tunes set by hand from the printed music in Christ in Song (1908), where no recording could
 * be found: the melody alone. By pew-book number (the file is tunes/cis/<n>.mid).
 */
export const FROM_PRINT: readonly number[] = [
  69, 105, 112, 116, 129, 145, 153, 157, 158, 159, 163, 174, 213, 229, 232, 235, 240, 266, 278, 280, 281, 286, 293, 298,
];

/**
 * Hymns whose usual files are a different melody from the one printed with the hymn: 1908
 * number -> the SDA Hymnal tune that is the right one. "Just As I Am" (145) is Bradbury's
 * WOODWORTH, which is SDA Hymnal 314; its other files (and SDA 313) are SAFFRON WALDEN.
 */
const OWN_TUNE: Record<number, number> = { 145: 314 };

/**
 * The tune file for an entry. The original tune comes first: the SDA Hymnal's (words not
 * under copyright), then the Christ in Song app's by pew-book number. A tune an Elder
 * uploaded in Version 55 plays only where the hymn has no other music (some were the wrong
 * tune, e.g. for "Just As I Am"); nobody can upload tunes in this app.
 */
export function tunePath(e: Entry, available: TuneList): string | null {
  const h = e.hymn;
  const elder = available.elder ?? [];
  const own = OWN_TUNE[h.n];
  if (own && available.sdah.includes(own)) return `tunes/sdah/${String(own).padStart(3, '0')}.mid`;
  if (h.sd && !h.cr && available.sdah.includes(h.sd)) return `tunes/sdah/${String(h.sd).padStart(3, '0')}.mid`;
  if (h.z && available.cis.includes(h.z)) return `tunes/cis/${h.z}.mid`;
  if (h.n < 2000 && elder.includes(h.n)) return `tunes/elder/${h.n}.mid`;
  if (h.m && elder.includes(h.m)) return `tunes/elder/${h.m}.mid`;
  return null;
}

/** A piece of text, or a hymn number in it ("Hymn 214", "Song 26", "CIS 105", "SDAH 100"). */
export interface HymnPiece {
  text: string;
  hymn?: number;
  /** The book it names, when it names one. */
  book?: Book;
}
const HYMN_RE = /\b(hymn|song|cis|sdah|sda\s+hymnal)\s*(?:no\.?|number|#)?\s*(\d{1,3})\b/gi;
/** Finds the hymn numbers in a line of text and returns it as pieces to link. */
export function linkHymns(text: string): HymnPiece[] {
  const out: HymnPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(HYMN_RE)) {
    const n = Number(m[2]);
    if (!(n >= 1)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    const word = m[1]!.toLowerCase();
    out.push({
      text: m[0],
      hymn: n,
      ...(word === 'cis' ? { book: 'z' as Book } : word.startsWith('sda') ? { book: 'sdah' as Book } : {}),
    });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out.length ? out : [{ text }];
}
