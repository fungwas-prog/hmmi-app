/**
 * Service notes as a study to read: the Elders' fields, or a summary pasted from
 * elsewhere, sorted into a big idea, titled sections, lists, quotes, the order of
 * service, takeaways and prayer points. Bible references in the text become links.
 *
 * Plain text is never lost: a line the rules do not recognise is kept as a paragraph.
 */
import { BOOKS, CHAPTERS, readingRefs, type Ref } from './bible.js';
import type { SermonNote } from './library.js';

/** A run of text, linked to a passage when it is a Bible reference. */
export interface Piece {
  text: string;
  ref?: Ref;
}

export type Block =
  | { kind: 'p'; pieces: Piece[] }
  | { kind: 'quote'; pieces: Piece[] }
  | { kind: 'list'; ordered: boolean; items: Piece[][] };

export interface Section {
  id: string;
  kind: 'notes' | 'point' | 'programme';
  title: string;
  blocks: Block[];
  /** "Pray: …" lines in this part, for a Pause and pray after it. */
  prayer?: Piece[][];
}

export interface Study {
  bigIdea: Piece[] | null;
  readings: { label: string; ref: Ref | null }[];
  sections: Section[];
  takeaways: Piece[][];
  prayerPoints: Piece[][];
  minutes: number;
}

// Book names as written in notes: full names, and the usual short forms.
const SHORT = [
  'Gen',
  'Ex',
  'Exod',
  'Lev',
  'Num',
  'Deut',
  'Dt',
  'Josh',
  'Judg',
  '1 Sam',
  '2 Sam',
  '1 Kgs',
  '2 Kgs',
  '1 Kings',
  '2 Kings',
  '1 Chr',
  '2 Chr',
  'Neh',
  'Est',
  'Ps',
  'Psa',
  'Psalm',
  'Prov',
  'Pr',
  'Eccl',
  'Ecc',
  'Song',
  'Isa',
  'Jer',
  'Lam',
  'Ezek',
  'Eze',
  'Dan',
  'Hos',
  'Obad',
  'Mic',
  'Nah',
  'Hab',
  'Zeph',
  'Hag',
  'Zech',
  'Mal',
  'Mt',
  'Matt',
  'Mk',
  'Lk',
  'Jn',
  'Jhn',
  'Rom',
  '1 Cor',
  '2 Cor',
  'Gal',
  'Eph',
  'Phil',
  'Col',
  '1 Thess',
  '2 Thess',
  '1 Thes',
  '2 Thes',
  '1 Tim',
  '2 Tim',
  'Tit',
  'Phlm',
  'Philem',
  'Heb',
  'Jas',
  '1 Pet',
  '2 Pet',
  '1 Jn',
  '2 Jn',
  '3 Jn',
  'Rev',
];
const FULL = new Set<string>(BOOKS);
const NAMES = [...BOOKS, ...SHORT].sort((a, b) => b.length - a.length);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*');
// Capitalised names only ("mark 10" in a sentence is not Mark 10), then chapter[:verse[-verse]].
const REF_RE = new RegExp(
  `(?<![\\w])(${NAMES.map(esc).join('|')})\\.?\\s+(\\d{1,3})(?:\\s*:\\s*(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?)?(?![\\w:])`,
  'g',
);

/** Finds the Bible references in a line of text and returns it as linked pieces. */
export function linkRefs(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(REF_RE)) {
    const [whole, name, chapter, verse] = m;
    const found = readingRefs(whole)[0]?.ref;
    // A short name needs a verse ("Song 214" in a programme is a hymn); the chapter must exist.
    const ok =
      found &&
      (verse !== undefined || FULL.has(name!.replace(/\s+/g, ' '))) &&
      Number(chapter) >= 1 &&
      Number(chapter) <= CHAPTERS[found.book - 1]!;
    if (!ok) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: whole, ref: found });
    at = m.index + whole.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out.length ? out : [{ text }];
}

const BIG_IDEA = /^(?:big\s+idea|main\s+idea|central\s+truth|key\s+thought|summary|theme)\s*[:–-]\s*(.+)$/i;
const PRAYER = /^(?:prayer\s+points?|prayer\s+requests?|let\s+us\s+pray|pray(?:er)?\s+for)$/i;
const TAKEAWAY =
  /^(?:key\s+takeaways?|takeaways?|applications?|lessons?|action\s+points?|what\s+this\s+means(?:\s+for\s+us)?)$/i;
const PROGRAMME = /^(?:programme|program|order\s+of\s+(?:service|worship)|service\s+order|running\s+order)$/i;
// A programme item: a time, or a known part of the service.
const PROG_ITEM =
  /^(?:\d{1,2}[:.]\d{2}\s*(?:am|pm|hrs?)?\b|(?:opening|closing|intercessory)\s+(?:prayer|hymn|song)|(?:opening|closing)\b|hymn\s*(?:no\.?\s*)?\d+|song\s*(?:no\.?\s*)?\d+|welcome|announcements?|benediction|doxology|offertory|tithes?\s+and\s+offerings?|scripture\s+reading|special\s+(?:music|song|item)|children'?s\s+story|mission\s+story|sermon\b)/i;
const BULLET = /^(?:[-*•▪▸◦–]\s+)(.+)$/;
const NUMBERED = /^(\d{1,2})[.)]\s+(.+)$/;

/** A heading's text, or null. Numbered lines are headings only when a paragraph follows them. */
function headingOf(line: string, next: string | undefined): string | null {
  const md = line.match(/^#{1,4}\s+(.+)$/);
  if (md) return md[1]!.trim();
  if (line.length <= 60 && /^[^.!?]+:$/.test(line)) return line.slice(0, -1).trim();
  const letters = line.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 4 && line.length <= 60 && line === line.toUpperCase() && !/\d[:.]\d{2}/.test(line))
    return line.toLowerCase().replace(/(^|[\s(])\p{L}/gu, (c) => c.toUpperCase());
  const point = line.match(/^(?:point\s+\d+\s*[:.–-]\s*|(?:\d{1,2}|[IVX]{1,4})[.)]\s+)(.+)$/i);
  if (point && line.length <= 70 && !/[.!?;,]$/.test(line) && next && !NUMBERED.test(next) && !BULLET.test(next))
    return line.replace(/^point\s+(\d+)\s*[:.–-]\s*/i, '$1. ');
  return null;
}

/** Splits a field written one item per line (with or without bullets). */
export function listOf(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•▪▸◦–]|\d{1,2}[.)])\s+/, '').trim())
    .filter(Boolean);
}

/** The note as a study. */
export function studyOf(note: SermonNote): Study {
  let bigIdea = note.bigIdea?.trim() || null;
  const takeaways = listOf(note.takeaways);
  const prayers = listOf(note.prayerPoints);
  const sections: Section[] = [];
  const programme: string[] = [];
  let section: Section | null = null;
  let mode: 'text' | 'prayer' | 'takeaway' | 'programme' = 'text';
  let seq = 0;

  const open = (title: string, kind: Section['kind']) => {
    section = { id: `s${++seq}`, kind, title, blocks: [] };
    sections.push(section);
    return section;
  };
  const add = (block: Block) => {
    const s = section ?? open('Notes', 'notes');
    const last = s.blocks[s.blocks.length - 1];
    if (block.kind === 'list' && last?.kind === 'list' && last.ordered === block.ordered)
      last.items.push(...block.items);
    else s.blocks.push(block);
  };

  const lines = (note.notes ?? '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    let next: string | undefined;
    for (let j = i + 1; j < lines.length && next === undefined; j++) if (lines[j]!.trim()) next = lines[j]!.trim();

    const big = line.match(BIG_IDEA);
    if (big && !bigIdea) {
      bigIdea = big[1]!.trim();
      continue;
    }
    const heading = headingOf(line, next);
    if (heading) {
      const plain = heading.replace(/[:.]+$/, '').trim();
      mode = PRAYER.test(plain)
        ? 'prayer'
        : TAKEAWAY.test(plain)
          ? 'takeaway'
          : PROGRAMME.test(plain)
            ? 'programme'
            : 'text';
      if (mode === 'text') open(heading, 'point');
      else section = null;
      continue;
    }
    const item = line.replace(/^(?:[-*•▪▸◦–]|\d{1,2}[.)])\s+/, '').trim();
    if (mode === 'prayer') {
      if (!prayers.includes(item)) prayers.push(item);
      continue;
    }
    if (mode === 'takeaway') {
      if (!takeaways.includes(item)) takeaways.push(item);
      continue;
    }
    // The order of service: under its heading, or programme lines before the message starts.
    if (mode === 'programme' || (!section && PROG_ITEM.test(item))) {
      programme.push(item);
      continue;
    }
    // "Pray: …" (or "Let us pray: …") in a part: a prayer to pause for after it.
    const pray = mode === 'text' && line.match(/^(?:pray|prayer|let\s+us\s+pray)\s*[:–-]\s*(.+)$/i);
    if (pray) {
      const s = section ?? open('Notes', 'notes');
      (s.prayer ??= []).push(linkRefs(pray[1]!.trim()));
      continue;
    }
    const quote = line.match(/^>\s*(.+)$/) ?? line.match(/^["“](.+)["”]\s*(?:[-–—]\s*.+)?$/);
    if (quote) {
      add({ kind: 'quote', pieces: linkRefs(quote[0].startsWith('>') ? quote[1]! : line) });
      continue;
    }
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    if (bullet || numbered) {
      add({ kind: 'list', ordered: !!numbered, items: [linkRefs((bullet?.[1] ?? numbered![2]!).trim())] });
      continue;
    }
    add({ kind: 'p', pieces: linkRefs(line) });
  }

  const kept = sections.filter((s) => s.blocks.length || s.prayer?.length);
  if (programme.length)
    kept.push({
      id: `s${++seq}`,
      kind: 'programme',
      title: 'Order of service',
      blocks: [{ kind: 'list', ordered: false, items: programme.map((p) => [{ text: p }]) }],
    });

  const words = [note.sermonTitle, bigIdea, note.notes, note.takeaways, note.prayerPoints]
    .join(' ')
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w)).length;
  return {
    bigIdea: bigIdea ? linkRefs(bigIdea) : null,
    readings: note.readings ? readingRefs(note.readings) : [],
    sections: kept,
    takeaways: takeaways.map(linkRefs),
    prayerPoints: prayers.map(linkRefs),
    minutes: Math.max(1, Math.round(words / 180)),
  };
}

/** Whether there is more to read than the Home card shows. */
export const hasStudy = (note: SermonNote) => !!(note.notes?.trim() || note.bigIdea?.trim() || note.takeaways?.trim());

/** Plain text of pieces (for reading aloud). */
export const plain = (pieces: Piece[]) => pieces.map((p) => p.text).join('');

export interface LeadStep {
  id: string;
  label: string;
  /** The part of the study to show for it. */
  part: string;
  minutes: number;
}

/**
 * A plan for leading the study in a set time (Sabbath School, Bible study): opening, each
 * part (longer parts get more time), the takeaways, and prayer to close.
 */
export function leaderPlan(study: Study, total = 45): LeadStep[] {
  const parts = study.sections.filter((s) => s.kind !== 'programme');
  const ends = 5 + 5 + (study.takeaways.length ? 5 : 0);
  const words = (s: Section) =>
    s.blocks.reduce(
      (n, b) => n + (b.kind === 'list' ? b.items.map(plain) : [plain(b.pieces)]).join(' ').split(/\s+/).length,
      0,
    ) + 20;
  const all = parts.reduce((n, s) => n + words(s), 0) || 1;
  const room = Math.max(parts.length * 3, total - ends);
  const steps: LeadStep[] = [{ id: 'open', label: 'Welcome and opening prayer', part: 'overview', minutes: 5 }];
  let given = 0;
  parts.forEach((s, i) => {
    const m = i === parts.length - 1 ? room - given : Math.max(3, Math.round((room * words(s)) / all));
    given += m;
    steps.push({ id: s.id, label: s.title, part: s.id, minutes: Math.max(3, m) });
  });
  if (study.takeaways.length)
    steps.push({ id: 'apply', label: 'Living it out (takeaways)', part: 'takeaways', minutes: 5 });
  steps.push({
    id: 'close',
    label: 'Pause and pray, and close',
    part: study.prayerPoints.length ? 'prayer' : steps.at(-1)!.part,
    minutes: 5,
  });
  return steps;
}
