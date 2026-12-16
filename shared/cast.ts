/**
 * Character voices for reading the Bible aloud (BSB). The BSB marks speech with quotation
 * marks, “outer” and ‘inner’, so who speaks can be told apart with no hand work:
 *   narrator   the narration
 *   jesus      words of Christ (in verses the KJV prints in red)
 *   man/woman  anyone else speaking (a woman when the narration says so: she, Mary…)
 *   innerMan/innerWoman  someone quoted inside a speech (the people in a parable)
 * A speech can run over many verses (and chapters): “ at the start of a verse inside a
 * speech continues it. ’ is also the apostrophe (“it’s”), so it only closes a quotation
 * after punctuation.
 */

export type Role = 'narrator' | 'jesus' | 'man' | 'woman' | 'innerMan' | 'innerWoman';
export interface Spoken {
  text: string;
  role: Role;
}

const WOMAN =
  /\b(she|her|woman|women|wife|mother|daughters?|sisters?|virgins|maid(en)?s?|queen|widow|Mary|Martha|Sarah|Sarai|Rebekah|Rachel|Leah|Ruth|Naomi|Hannah|Deborah|Esther|Elizabeth|Anna|Miriam|Abigail|Bathsheba|Jezebel|Delilah|Hagar|Eve|Lydia|Priscilla|Dorcas|Tamar|Rahab|Orpah|Zipporah)\b/;
const MAN =
  /\b(he|He|him|his|man|men|king|father|son|brothers?|servants?|disciples|prophet|priest|angel|serpent|Lord|LORD|God|Gabriel|Satan|devil|Peter|Simon|Paul|Moses|David|Abraham|Isaac|Jacob|Joseph|John|Pilate|Herod|Elijah|Elisha|Samuel|Saul|Solomon|Aaron|Noah|Adam|Boaz|Pharaoh|Nathan|Thomas|Philip|Andrew|Judas|Nicodemus)\b/;
const JESUS = /\bJesus\b/;

type Who = 'jesus' | 'man' | 'woman';
/** Who the first person mentioned is: the subject of "X said…". */
function first(text: string): Who | null {
  const j = text.search(JESUS);
  const w = text.search(WOMAN);
  const m = text.search(MAN);
  const hits = (
    [
      [j, 'jesus'],
      [w, 'woman'],
      [m, 'man'],
    ] as [number, Who][]
  ).filter(([at]) => at >= 0);
  hits.sort((a, b) => a[0] - b[0]);
  return hits[0]?.[1] ?? null;
}

/** Who was mentioned last in recent text (the people of a story, when nothing closer says). */
function lastMentioned(text: string): Who | null {
  const at = (re: RegExp) => [...text.matchAll(new RegExp(re.source, 'g'))].at(-1)?.index ?? -1;
  const hits = (
    [
      [at(WOMAN), 'woman'],
      [at(MAN), 'man'],
    ] as [number, Who][]
  ).filter(([i]) => i >= 0);
  hits.sort((a, b) => b[0] - a[0]);
  return hits[0]?.[1] ?? null;
}

const SAYS = /\b(said|says|say|asked|answered|replied|told|cried|called|shouted|spoke|declared|prayed|commanded)\b/g;
const ONLY_LINKS = /^[\s,;:]*(and|then|so|but|now|again|also|later)?[\s,;:]*$/i;

/**
 * Who opens a quotation, from the words just before it: the subject of the speech verb
 * ("The woman answered…", "The angel appeared to her and said…"), or after it when it
 * comes first ("Then said Naomi"). null when the words do not say.
 */
function speakerBefore(before: string): Who | null {
  const sentence = before.split(/(?<=[.!?])\s+/).at(-1) ?? before;
  const verb = [...sentence.matchAll(SAYS)].at(-1);
  if (!verb) return null;
  const head = sentence.slice(0, verb.index);
  if (ONLY_LINKS.test(head)) return first(sentence.slice(verb.index + verb[0].length));
  // "When a Samaritan woman came…, Jesus said": the clause nearest the verb names the speaker.
  return first(head.split(',').at(-1)!) ?? first(head);
}
/** …or from the words just after it, when the quotation comes first (“…,” the serpent told her / said the woman). */
function speakerAfter(after: string): Who | null {
  const m = after.match(
    /^[\s,]*([^.!?“‘]{0,60}?)\b(said|says|asked|answered|replied|told|cried|called|shouted)\b\s*([^.!?,“‘]{0,40})/,
  );
  if (!m) return null;
  return m[1]!.trim() ? first(m[1]!) : first(m[3]!);
}

interface Piece {
  text: string;
  depth: number;
  /** Where a quotation opens here (not a speech going on from before). */
  opens: boolean;
}

/** Splits a chapter's verses into who says what, verse by verse. */
export function castChapter(verses: readonly string[], christVerses: ReadonlySet<number> = new Set()): Spoken[][] {
  let depth = 0; // 0 narration, 1 “speech”, 2 ‘speech within it’
  let outer: Who = 'man';
  let inner: Who = 'man';
  let context = '';
  return verses.map((verse, vi) => {
    // 1. The verse in pieces, by how deep in quotation marks each is.
    const pieces: Piece[] = [];
    let buf = '';
    let opens = false;
    const cut = (next: number, opening: boolean) => {
      if (buf) pieces.push({ text: buf, depth, opens });
      buf = '';
      depth = next;
      opens = opening;
    };
    for (let i = 0; i < verse.length; i++) {
      const c = verse[i]!;
      const prev = verse[i - 1] ?? ' ';
      if (c === '“') {
        // At the start of a verse inside a speech: the same speech goes on.
        if (depth >= 1 && verse.slice(0, i).trim() === '') buf += c;
        else {
          cut(1, true);
          buf += c;
        }
      } else if (c === '”') {
        buf += c;
        cut(0, false);
      } else if (c === '‘' && depth >= 1 && !/\p{L}/u.test(prev)) {
        cut(2, true);
        buf += c;
      } else if (c === '’' && depth === 2 && /[.,!?;:—–-]/.test(prev)) {
        buf += c;
        cut(1, false);
      } else buf += c;
    }
    cut(depth, false);

    // 2. Who says each piece.
    const christ = christVerses.has(vi + 1);
    const out: Spoken[] = [];
    pieces.forEach((p, k) => {
      if (p.opens) {
        const before = pieces
          .slice(0, k)
          .filter((x) => x.depth === p.depth - 1)
          .map((x) => x.text)
          .join('');
        const after = pieces.slice(k + 1).find((x) => x.depth < p.depth)?.text ?? '';
        // “…,” said the woman. “…”: a quotation that picks up again is the same speaker.
        const resumes = pieces.slice(0, k).some((x) => x.depth === p.depth);
        const told = speakerBefore(before) ?? (resumes ? null : speakerAfter(after));
        const g: Who =
          told ??
          (resumes ? (p.depth === 1 ? outer : inner) : null) ??
          (christ && p.depth === 1 ? 'jesus' : null) ??
          lastMentioned(context) ??
          'man';
        if (p.depth === 1) outer = g;
        else inner = g === 'jesus' ? 'man' : g;
      } else if (p.depth === 1 && k === 0 && christ && outer !== 'woman') outer = 'jesus';
      const role: Role =
        p.depth === 0 ? 'narrator' : p.depth === 1 ? outer : inner === 'woman' ? 'innerWoman' : 'innerMan';
      const last = out.at(-1);
      if (last && last.role === role) last.text += p.text;
      else out.push({ text: p.text, role });
    });
    context = (context + ' ' + verse).slice(-400);
    return out.length ? out : [{ text: verse, role: 'narrator' }];
  });
}

/**
 * The cast in the character voices (VCTK speaker numbers), chosen by ear-free measurement:
 * men speak at about 80–150 Hz, women 160–245 Hz. A steady narrator, a lower and slower
 * voice for Jesus, and different voices for others and for people quoted inside a speech.
 */
export const CAST: Record<Role, number> = {
  narrator: 95, // p226, English man
  jesus: 10, // p274, man, lower and slower
  man: 60, // p232, man
  woman: 90, // p228, woman
  innerMan: 81, // p243, man
  innerWoman: 107, // p225, woman
};

/** With one voice only (the phone's): the same voice, higher or lower. */
export const PITCH: Record<Role, number> = {
  narrator: 1,
  jesus: 0.85,
  man: 0.92,
  woman: 1.3,
  innerMan: 1.05,
  innerWoman: 1.2,
};
