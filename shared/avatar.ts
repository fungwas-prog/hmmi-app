/** Initials and a colour for a person's circle in lists. */
import { isAddressWord } from './duplicates.js';

/** "Sr Mirriam Mukumbi" -> "MM"; "Bana Ruth" -> "BR"; one name -> its first letter. */
export function initials(name: string): string {
  const all = name.trim().split(/\s+/).filter(Boolean);
  const own = all.filter((w) => !isAddressWord(w) && /^\p{L}/u.test(w));
  const w = own.length ? own : all;
  const first = w[0]?.[0] ?? '?';
  const last = w.length > 1 ? w[w.length - 1]![0]! : own.length ? '' : (all[1]?.[0] ?? '');
  return (first + last).toUpperCase();
}

const HUES = [212, 262, 330, 20, 150, 185, 45, 290];
/** One of eight soft colours, the same every time for the same name. */
export function hueOf(name: string): number {
  let h = 0;
  for (const c of name.trim().toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length]!;
}
