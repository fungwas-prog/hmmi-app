/**
 * Who speaks in the KJV, verse by verse, for reading aloud with character voices.
 * The KJV has no quotation marks, so each verse is lined up with the same verse in the BSB
 * (whose speakers are known from its quotation marks, shared/cast.ts) and with the KJV's own
 * red letters for the words of Christ. Clauses (between , ; : ? ! .) are matched to the BSB's
 * parts by the words they share, by speech verbs ("said unto them,"), and in order.
 *
 * Writes content/bible/KJV-voices.json: { book: { chapter: { verse: [[role, end], …] } } },
 * `end` being where each part ends in the verse. Verses that are all narration are left out.
 * Hand-checked verses (content/bible/KJV-voices-checked.json, same form) win over these.
 * Also writes .cache/kjv-voices-review.txt: the verses it is least sure of, to look over.
 *
 * Run: node --experimental-strip-types scripts/kjv-voices.ts
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { castBook, type Role } from '../shared/cast.ts';

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const red: Record<string, Record<string, Record<string, 1 | string[]>>> = read(
  'content/bible/KJV-words-of-christ.json',
);
const checked: Record<string, Record<string, Record<string, [Role, number][]>>> = existsSync(
  'content/bible/KJV-voices-checked.json',
)
  ? read('content/bible/KJV-voices-checked.json')
  : {};

const STOP = new Set(
  'a an the and or but of to in on at by for with from unto into upon that this these those it its is was were be been are am art hast hath have has had do did doth not no nor so as if then than there their them they he him his she her we us our you your ye thee thou thy thine i me my mine shall will would should which who whom what when whose said saith say saying'.split(
    ' ',
  ),
);
const stem = (w: string) => w.replace(/(eth|est|ing|ed|es|s)$/, '');
const words = (t: string) =>
  new Set((t.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !STOP.has(w) && w.length > 2).map(stem));
const overlap = (a: Set<string>, b: Set<string>) => {
  if (!a.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / a.size;
};
// "Jesus answered and said unto her," "saith unto him," "saying," — narration that opens speech.
const OPENS =
  /\b(said|saith|say|saying|answered|spake|spoke|cried|called|asked|commanded|told|sware|prayed|replied|sent)\b[^,;:]{0,60}[,:]\s*$/i;

interface Clause {
  start: number;
  end: number;
  text: string;
}
function clauses(verse: string): Clause[] {
  const out: Clause[] = [];
  let start = 0;
  for (const m of verse.matchAll(/[,;:?!.]\s+/g)) {
    const end = m.index + m[0].length;
    out.push({ start, end, text: verse.slice(start, end) });
    start = end;
  }
  if (start < verse.length) out.push({ start, end: verse.length, text: verse.slice(start) });
  return out;
}

/** The KJV verse's red (words of Christ) character ranges. */
function redRanges(verse: string, mark: 1 | string[] | undefined): [number, number][] {
  if (mark === 1) return [[0, verse.length]];
  const out: [number, number][] = [];
  for (const frag of mark ?? []) {
    const at = verse.indexOf(frag);
    if (at >= 0) out.push([at, at + frag.length]);
  }
  return out;
}

const review: { score: number; line: string }[] = [];
const result: Record<string, Record<string, Record<string, [Role, number][]>>> = {};
let speechVerses = 0;

for (let book = 1; book <= 66; book++) {
  const f = String(book).padStart(2, '0');
  const kjv: string[][] = read(`content/bible/KJV/${f}.json`).c;
  const bsb: string[][] = read(`content/bible/BSB/${f}.json`).c;
  const bookRed = red[String(book - 1)] ?? {};
  const christ = Object.fromEntries(Object.entries(bookRed).map(([c, vs]) => [c, Object.keys(vs).map(Number)]));
  const castByChapter = castBook(bsb, christ);
  kjv.forEach((kv, ci) => {
    const ch = String(ci + 1);
    const chRed = bookRed[ch] ?? {};
    const cast = castByChapter[ci] ?? [];
    kv.forEach((verse, vi) => {
      const v = String(vi + 1);
      const hand = checked[book]?.[ch]?.[v];
      const parts = (cast[vi] ?? []).filter((s) => /\p{L}/u.test(s.text));
      // Merge neighbouring parts of the same voice.
      const segs: { role: Role; words: Set<string>; text: string }[] = [];
      for (const p of parts) {
        const last = segs.at(-1);
        if (last && last.role === p.role) {
          last.text += p.text;
          last.words = words(last.text);
        } else segs.push({ role: p.role, text: p.text, words: words(p.text) });
      }
      const reds = redRanges(verse, chRed[v]);
      if (!hand && segs.every((s) => s.role === 'narrator') && !reds.length) return;
      speechVerses++;
      let spans: [Role, number][];
      let score: number;
      if (hand) spans = hand;
      else {
        const cl = clauses(verse);
        const inRed = (c: Clause) => reds.some(([a, b]) => c.start + c.text.trim().length / 2 >= a && c.start < b);
        // Score of clause i read in the voice of part j.
        const fit = (i: number, j: number) => {
          const c = cl[i]!;
          const s = segs[j]!;
          let x = overlap(words(c.text), s.words) * 2;
          const opener = OPENS.test(c.text);
          if (opener) x += s.role === 'narrator' ? 1.5 : -1.5;
          if (i > 0 && OPENS.test(cl[i - 1]!.text) && s.role !== 'narrator') x += 0.8;
          // Red letters are Jesus speaking, and those he quotes (a parable's people) are red too:
          // inside red, not the narrator; outside it, not Jesus.
          if (reds.length)
            x += inRed(c) ? (s.role === 'narrator' ? -2 : s.role === 'jesus' ? 0.5 : 0) : s.role === 'jesus' ? -2 : 0;
          return x;
        };
        const n = cl.length;
        if (!segs.length) segs.push({ role: 'narrator', text: verse, words: words(verse) });
        const m = segs.length;
        // Each clause on its own: the translations can order a verse differently ("And he said,
        // Here am I" / "“Here I am,” he answered"), so the words and speech verbs lead, and
        // where in the verse it is only breaks ties.
        const pick: number[] = [];
        cl.forEach((c, i) => {
          // Inside a speech, "hath God said," is still the speaker's: it opens a quotation
          // within theirs, not narration.
          // (A new sentence or clause starting "And he said," is narration again.)
          const inSpeech =
            i > 0 &&
            segs[pick[i - 1]!]!.role !== 'narrator' &&
            !/[.!?]\s*$/.test(cl[i - 1]!.text) &&
            (!/^\s*(and|then|so|but|now|therefore|again)\b/i.test(c.text) ||
              // "…and we said," / "and I said," inside a speech: the speaker telling their own words.
              /^\s*(and|then|so|but)\s+(I|we)\s/i.test(c.text));
          // ("God called unto him…, and said," is still narration: two speech verbs in a row.)
          const goesOn = /^\s*(and|then|so|but|saying)\b/i.test(c.text) && OPENS.test(c.text);
          const afterOpener =
            !goesOn && i > 0 && OPENS.test(cl[i - 1]!.text) && segs[pick[i - 1]!]!.role === 'narrator';
          let bestJ = 0;
          let bestX = -Infinity;
          for (let j = 0; j < m; j++) {
            let x = fit(i, j) - 0.6 * Math.abs((i + 0.5) / n - (j + 0.5) / m);
            if (inSpeech && OPENS.test(c.text)) x += j === pick[i - 1] ? 3 : segs[j]!.role === 'narrator' ? -1.5 : 0;
            // Neighbouring clauses lean to the same voice; after "he said," to a different one.
            if (i > 0 && !OPENS.test(cl[i - 1]!.text) && j === pick[i - 1]) x += 0.3;
            if (afterOpener && j !== pick[i - 1] && segs[j]!.role !== 'narrator') x += 0.7;
            // Straight after "and he said,": the speech begins, whatever verbs it has itself.
            if (afterOpener && OPENS.test(c.text)) x += segs[j]!.role === 'narrator' ? -3 : 1.5;
            if (x > bestX) [bestX, bestJ] = [x, j];
          }
          pick.push(bestJ);
        });
        spans = [];
        for (let i = 0; i < n; i++) {
          const role = segs[pick[i]!]!.role;
          const last = spans.at(-1);
          if (last && last[0] === role) last[1] = cl[i]!.end;
          else spans.push([role, cl[i]!.end]);
        }
        // How sure: the words shared per clause, and every speaker in the BSB found here.
        const used = new Set(pick);
        const missing = segs.filter((s, k) => !used.has(k) && s.role !== 'narrator' && s.words.size >= 2).length;
        const share = cl.reduce((t, c, i) => t + overlap(words(c.text), segs[pick[i]!]!.words), 0) / n;
        score = share - missing * 0.5;
        review.push({
          score,
          line: `${book} ${ch}:${v} [${score.toFixed(2)}] ${spans
            .map(([r, e], k) => `${r}: ${verse.slice(k ? spans[k - 1]![1] : 0, e).trim()}`)
            .join(' | ')}\n      BSB: ${segs.map((s) => `${s.role}: ${s.text.trim()}`).join(' | ')}`,
        });
      }
      if (spans.length === 1 && spans[0]![0] === 'narrator') return;
      ((result[book] ??= {})[ch] ??= {})[v] = spans;
    });
  });
}

writeFileSync('content/bible/KJV-voices.json', JSON.stringify(result));
mkdirSync('.cache', { recursive: true });
review.sort((a, b) => a.score - b.score);
writeFileSync('.cache/kjv-voices-review.txt', review.map((r) => r.line).join('\n'));
const low = review.filter((r) => r.score < 0.25).length;
console.log(`KJV voices: ${speechVerses} verses with speech; ${low} to look over (score < 0.25).`);
