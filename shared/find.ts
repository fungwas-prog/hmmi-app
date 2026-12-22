/**
 * One search for the whole app: what a few typed words could mean. Each kind is worked out on
 * the phone from what this person may already open; nothing here widens what they can see.
 */
import { CHAPTERS, parseRef, refLabel, type Ref } from './bible.js';

/** A Bible reference that exists ("John 3:16", "ps 23"), or null. A book alone needs 3 letters. */
export function findRef(text: string): { ref: Ref; label: string } | null {
  const t = text.trim();
  const ref = parseRef(t);
  if (!ref || (!/\d\s*(?:[:.]\s*\d+)?$/.test(t) && t.replace(/[^a-z]/gi, '').length < 3)) return null;
  const chapters = CHAPTERS[ref.book - 1] ?? 0;
  return ref.chapter >= 1 && ref.chapter <= chapters ? { ref, label: refLabel(ref) } : null;
}

/** "hymn 12", "cis 12", "no. 12" or "12" -> 12. */
export function hymnNumber(text: string): number | null {
  const m = text.trim().match(/^(?:hymns?|cis|sdah|no\.?|number|#)?\s*#?(\d{1,3})$/i);
  return m ? Number(m[1]) : null;
}

const CODE = '[2-9A-HJ-NP-Z]{5}';
/**
 * The receipts (R…), collections (C…) and money requests (REQ-…) a number could be: the whole
 * number, or its last five characters for this year and the last.
 */
export function moneyNumbers(text: string, today: string): { receipts: string[]; requests: string[] } {
  const t = text.trim().toUpperCase().replace(/\s+/g, '');
  if (new RegExp(`^[RC]\\d{4}-${CODE}$`).test(t)) return { receipts: [t], requests: [] };
  if (new RegExp(`^REQ-\\d{4}-${CODE}$`).test(t)) return { receipts: [], requests: [t] };
  // The end of a number alone: with a digit in it, or it is probably a word.
  if (!new RegExp(`^${CODE}$`).test(t) || !/\d/.test(t)) return { receipts: [], requests: [] };
  const y = Number(today.slice(0, 4));
  const years = [y, y - 1];
  return {
    receipts: years.flatMap((n) => [`R${n}-${t}`, `C${n}-${t}`]),
    requests: years.map((n) => `REQ-${n}-${t}`),
  };
}

/** Titles that hold every word typed; those that start with the text first, at most `limit`. */
export function findTitles<T extends { title: string }>(list: readonly T[], text: string, limit = 6): T[] {
  const needle = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (needle.length < 2) return [];
  const words = needle.split(' ');
  const rank = (t: string) => (t.startsWith(needle) ? 0 : t.split(/\W+/).some((w) => w.startsWith(words[0]!)) ? 1 : 2);
  return list
    .filter((x) => words.every((w) => x.title.toLowerCase().includes(w)))
    .sort((a, b) => rank(a.title.toLowerCase()) - rank(b.title.toLowerCase()) || a.title.localeCompare(b.title))
    .slice(0, limit);
}
