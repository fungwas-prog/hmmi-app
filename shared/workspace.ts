/**
 * The Elders' workspace (Version 55's Library → Elders' workspace): sermons, Bible
 * studies, Sabbath School and devotional material, written in the app and kept
 * among the Elders (or private to the writer).
 */
import { BOOKS, parseRef } from './bible.js';
import type { IconName } from './icons.js';

export const DOC_KINDS = {
  sermon: 'Sermon',
  study: 'Bible study',
  sabbath: 'Sabbath School',
  devotional: 'Devotional',
  other: 'Other',
} as const;
export type DocKind = keyof typeof DOC_KINDS;
export const DOC_ICONS: Record<DocKind, IconName> = {
  sermon: 'mic',
  study: 'bible',
  sabbath: 'guide',
  devotional: 'care',
  other: 'notes',
};

/** Starting outlines (the editor's HTML). */
export const TEMPLATES: Record<DocKind, string> = {
  sermon: [
    '<h1>Sermon title</h1>',
    '<p><strong>Text:</strong> </p><p><strong>Theme:</strong> </p><p><strong>Date and service:</strong> </p>',
    '<h2>Introduction</h2><p></p>',
    '<h2>1. First point</h2><p></p><blockquote><p>Scripture</p></blockquote><p><em>Illustration:</em> </p>',
    '<h2>2. Second point</h2><p></p>',
    '<h2>3. Third point</h2><p></p>',
    '<h2>Application</h2><ul><li><p></p></li></ul>',
    '<h2>Conclusion and appeal</h2><p></p>',
    '<h2>Closing prayer and hymn</h2><p></p>',
  ].join(''),
  study: [
    '<h1>Bible study</h1>',
    '<p><strong>Topic:</strong> </p><p><strong>Key text:</strong> </p>',
    '<h2>Opening question</h2><p></p>',
    '<h2>Reading</h2><p></p>',
    '<h2>Questions</h2><ol><li><p></p></li><li><p></p></li><li><p></p></li></ol>',
    '<h2>What it means for us</h2><p></p>',
    '<h2>Summary</h2><p></p>',
  ].join(''),
  sabbath: [
    '<h1>Sabbath School lesson</h1>',
    '<p><strong>Lesson and week:</strong> </p><p><strong>Memory text:</strong> </p>',
    '<h2>Sunday</h2><p></p><h2>Monday</h2><p></p><h2>Tuesday</h2><p></p><h2>Wednesday</h2><p></p><h2>Thursday</h2><p></p>',
    '<h2>Friday: further thought and discussion questions</h2><ol><li><p></p></li></ol>',
  ].join(''),
  devotional: '<h1>Devotional</h1><p><strong>Reading:</strong> </p><p></p><h2>Prayer</h2><p></p>',
  other: '<h1>Untitled</h1><p></p>',
};

export interface Passage {
  book: number;
  chapter: number;
  from: number | null;
  to: number | null;
  label: string;
}

/** "John 3:16-18", "Ps 23", "1 Cor 13:4–7" → a passage, or null. */
export function parsePassage(text: string): Passage | null {
  const m = text.trim().match(/^(.*?\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?\s*$/);
  if (!m) return null;
  const ref = parseRef(m[1]!);
  if (!ref) return null;
  const from = m[2] ? Number(m[2]) : null;
  const to = m[3] ? Number(m[3]) : from;
  if (from && to && to < from) return null;
  const name = BOOKS[ref.book - 1]!;
  return {
    book: ref.book,
    chapter: ref.chapter,
    from,
    to,
    label: `${name} ${ref.chapter}${from ? `:${from}${to && to !== from ? `–${to}` : ''}` : ''}`,
  };
}

/** The verses of a passage from a book's chapters (whole chapter when no verses are given; at most 60). */
export function passageVerses(chapters: string[][], p: Passage): { n: number; text: string }[] {
  const ch = chapters[p.chapter - 1] ?? [];
  const from = p.from ?? 1;
  const to = Math.min(p.to ?? ch.length, ch.length, from + 59);
  const out: { n: number; text: string }[] = [];
  for (let v = from; v <= to; v++) if (ch[v - 1]) out.push({ n: v, text: ch[v - 1]! });
  return out;
}

export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}’']+/gu) ?? []).length;
}

/** Minutes to preach it aloud (about 130 words a minute). */
export const preachMinutes = (words: number) => Math.max(1, Math.round(words / 130));

/**
 * Writing tidied for publishing: the first title (the outline's "Devotional") is left
 * out, since the published piece shows its own title, and so are empty lines at the
 * end and labels left unfilled ("Reading:" with nothing after it).
 */
export function forPublishing(html: string): string {
  return html
    .replace(/^\s*<h1[^>]*>[\s\S]*?<\/h1>/, '')
    .replace(/<p>\s*<strong>[^<]{1,40}:<\/strong>\s*<\/p>/g, '')
    .replace(/(<p>\s*(<br\s*\/?>)?\s*<\/p>\s*)+$/g, '')
    .trim();
}
