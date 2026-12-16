/**
 * The Bible, in Version 55's format: one file per book,
 * { n: "John", c: [[verse, verse, …], …] }, verse text with [added words] in
 * brackets (shown in italics). Words of Christ (KJV) are kept per book as
 * { chapter: { verse: 1 | [fragments] } } (1 = the whole verse).
 */

export const TRANSLATIONS = { KJV: 'King James Version', BSB: 'Berean Standard Bible' } as const;
export type Translation = keyof typeof TRANSLATIONS;

export const BOOKS = [
  'Genesis',
  'Exodus',
  'Leviticus',
  'Numbers',
  'Deuteronomy',
  'Joshua',
  'Judges',
  'Ruth',
  '1 Samuel',
  '2 Samuel',
  '1 Kings',
  '2 Kings',
  '1 Chronicles',
  '2 Chronicles',
  'Ezra',
  'Nehemiah',
  'Esther',
  'Job',
  'Psalms',
  'Proverbs',
  'Ecclesiastes',
  'Song of Solomon',
  'Isaiah',
  'Jeremiah',
  'Lamentations',
  'Ezekiel',
  'Daniel',
  'Hosea',
  'Joel',
  'Amos',
  'Obadiah',
  'Jonah',
  'Micah',
  'Nahum',
  'Habakkuk',
  'Zephaniah',
  'Haggai',
  'Zechariah',
  'Malachi',
  'Matthew',
  'Mark',
  'Luke',
  'John',
  'Acts',
  'Romans',
  '1 Corinthians',
  '2 Corinthians',
  'Galatians',
  'Ephesians',
  'Philippians',
  'Colossians',
  '1 Thessalonians',
  '2 Thessalonians',
  '1 Timothy',
  '2 Timothy',
  'Titus',
  'Philemon',
  'Hebrews',
  'James',
  '1 Peter',
  '2 Peter',
  '1 John',
  '2 John',
  '3 John',
  'Jude',
  'Revelation',
] as const;
/** Index of Matthew: books before it are the Old Testament. */
export const NEW_TESTAMENT = 39;

/** Chapters in each book, Genesis first (1,189 in all; the same in KJV and BSB). */
export const CHAPTERS = [
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1,
  4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
] as const;

/** Book numbers are 1–66, as in the file names (KJV_43_John.json). */
export const bookFile = (book: number) => String(book).padStart(2, '0');

export type RedMarks = Record<string, Record<string, 1 | string[]>>;

export interface BibleBook {
  n: string;
  c: string[][];
  /** Words of Christ for this book, if any. */
  red?: RedMarks;
  /** BSB: the verses (by chapter) that hold words of Christ. */
  christ?: Record<string, number[]>;
  /** KJV: who speaks, by chapter and verse: [voice, where that part ends] (shared/cast.ts). */
  voices?: Record<string, Record<string, [string, number][]>>;
}

export interface Ref {
  book: number;
  chapter: number;
  verse?: number;
  /** The last verse of a range in the same chapter ("John 3:16-18" → 18). */
  to?: number;
}

const ALIASES: Record<string, number> = {};
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
BOOKS.forEach((name, i) => {
  const s = squash(name);
  ALIASES[s] = i + 1;
});
// Common short forms.
Object.assign(ALIASES, {
  gen: 1,
  ex: 2,
  exod: 2,
  lev: 3,
  num: 4,
  deut: 5,
  dt: 5,
  josh: 6,
  judg: 7,
  '1sam': 9,
  '2sam': 10,
  '1kgs': 11,
  '2kgs': 12,
  '1chr': 13,
  '2chr': 14,
  neh: 16,
  est: 17,
  ps: 19,
  psa: 19,
  psalm: 19,
  prov: 20,
  pr: 20,
  eccl: 21,
  ecc: 21,
  song: 22,
  sos: 22,
  isa: 23,
  jer: 24,
  lam: 25,
  ezek: 26,
  eze: 26,
  dan: 27,
  hos: 28,
  obad: 31,
  mic: 33,
  nah: 34,
  hab: 35,
  zeph: 36,
  hag: 37,
  zech: 38,
  mal: 39,
  mt: 40,
  matt: 40,
  mk: 41,
  lk: 42,
  jn: 43,
  jhn: 43,
  rom: 45,
  '1cor': 46,
  '2cor': 47,
  gal: 48,
  eph: 49,
  phil: 50,
  col: 51,
  '1thess': 52,
  '2thess': 53,
  '1thes': 52,
  '2thes': 53,
  '1tim': 54,
  '2tim': 55,
  tit: 56,
  phlm: 57,
  philem: 57,
  heb: 58,
  jas: 59,
  '1pet': 60,
  '2pet': 61,
  '1jn': 62,
  '2jn': 63,
  '3jn': 64,
  rev: 66,
});

/**
 * Reads "John 3:16", "Ps 23", "1 Cor 13", "Song of Solomon 2". A book name
 * alone opens chapter 1. A prefix of a name works when it is unambiguous
 * ("Phile" = Philemon), else the first match in Bible order.
 */
export function parseRef(text: string): Ref | null {
  const m = text.trim().match(/^(\d?\s*[a-zA-Z][a-zA-Z\s.]*?)\s*(\d+)?(?:\s*[:.]\s*(\d+))?\s*$/);
  if (!m) return null;
  const name = squash(m[1]!);
  if (!name) return null;
  let book = ALIASES[name];
  if (!book) {
    const i = BOOKS.findIndex((b) => squash(b).startsWith(name));
    if (i >= 0) book = i + 1;
  }
  if (!book) return null;
  return { book, chapter: m[2] ? Number(m[2]) : 1, verse: m[3] ? Number(m[3]) : undefined };
}

export const refLabel = (r: Ref) => `${BOOKS[r.book - 1]} ${r.chapter}${r.verse ? `:${r.verse}` : ''}`;

export interface Segment {
  text: string;
  red?: boolean;
  italic?: boolean;
}

/** Splits a verse into plain, red (words of Christ) and italic ([added words]) parts. */
export function segments(verse: string, mark: 1 | string[] | undefined): Segment[] {
  let parts: Segment[] = mark === 1 ? [{ text: verse, red: true }] : [{ text: verse }];
  if (Array.isArray(mark)) {
    for (const frag of mark) {
      const next: Segment[] = [];
      for (const p of parts) {
        const at = p.red ? -1 : p.text.indexOf(frag);
        if (at < 0) {
          next.push(p);
          continue;
        }
        if (at > 0) next.push({ text: p.text.slice(0, at) });
        next.push({ text: frag, red: true });
        if (at + frag.length < p.text.length) next.push({ text: p.text.slice(at + frag.length) });
      }
      parts = next;
    }
  }
  // [added words] in italics, without the brackets.
  return parts.flatMap((p) =>
    p.text
      .split(/(\[[^\]]*\])/)
      .filter(Boolean)
      .map((t) =>
        t.startsWith('[') && t.endsWith(']') ? { ...p, text: t.slice(1, -1), italic: true } : { ...p, text: t },
      ),
  );
}

/**
 * Splits service readings ("Colossians 3:1; Isaiah 14:4-7, Psalms 23") into passages,
 * each with the place to open (its first verse) when it can be read.
 */
export function readingRefs(text: string): { label: string; ref: Ref | null }[] {
  return text
    .split(/[;\n]|,(?!\s*\d)/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((label) => {
      const ref = parseRef(label.replace(/\s*[-–]\s*\d+(?::\d+)?\s*$/, '').replace(/,\s*\d+$/, ''));
      // A range of verses in the same chapter ("John 3:16-18").
      const to = label.match(/:\s*\d+\s*[-–]\s*(\d+)\s*$/)?.[1];
      return { label, ref: ref && ref.verse && to && Number(to) > ref.verse ? { ...ref, to: Number(to) } : ref };
    });
}

/** Selected verses as a reference: [3, 4, 5, 9] in John 3 → "John 3:3–5, 9". */
export function versesLabel(book: number, chapter: number, verses: readonly number[]): string {
  const vs = [...new Set(verses)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < vs.length;) {
    let j = i;
    while (j + 1 < vs.length && vs[j + 1] === vs[j]! + 1) j++;
    parts.push(i === j ? `${vs[i]}` : `${vs[i]}–${vs[j]}`);
    i = j + 1;
  }
  return `${BOOKS[book - 1]} ${chapter}:${parts.join(', ')}`;
}
