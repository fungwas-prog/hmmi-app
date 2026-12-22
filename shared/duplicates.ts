/**
 * Likely duplicate people, for an Elder to review. Nothing is merged
 * automatically: these are only suggestions.
 */

export interface DupCandidate {
  id: string;
  name: string;
  phone: string | null;
  kind: 'member' | 'visitor';
}

export type DupReason = 'same-phone' | 'same-name' | 'similar-name';

export interface DupPair {
  a: DupCandidate;
  b: DupCandidate;
  reason: DupReason;
  /** Stable id for the pair, whichever order: used to remember "not the same person". */
  key: string;
}

export const REASON_LABEL: Record<DupReason, string> = {
  'same-phone': 'Same phone number',
  'same-name': 'Same name',
  'similar-name': 'Similar name',
};

/**
 * Forms of respect, not names: Br, Sr, Mrs, Apostle, Elder… "Bana" (mother of) and
 * "Bashi" (father of) are followed by the child's name, not the person's own.
 */
const TITLES = new Set([
  'br',
  'bro',
  'brother',
  'sr',
  'sis',
  'sister',
  'mr',
  'mrs',
  'ms',
  'miss',
  'madam',
  'mama',
  'mum',
  'apostle',
  'elder',
  'pastor',
  'deacon',
  'deaconess',
  'dr',
  'rev',
  'reverend',
  'evangelist',
  'prophet',
  'prophetess',
  'bishop',
  'overseer',
  'mother',
  'father',
]);
const PARENT: Record<string, 'mother' | 'father'> = { bana: 'mother', bashi: 'father' };

/** A word that is a form of respect (Br, Sr, Mrs, Apostle…), or Bana / Bashi. */
export const isAddressWord = (w: string) => {
  const k = w.toLowerCase().replace(/[^a-z]/g, '');
  return TITLES.has(k) || k in PARENT;
};

/**
 * What to call someone in a short list or a greeting. Usually their first name
 * ("Mirriam" for "Sr Mirriam Mukumbi"); but "Bana Ruth", "Mr Nyirongo" or "Br Alex"
 * whole, since there a form of respect is part of how they are known, and a lone
 * word after a title may be a surname. Their "known as", if their name is only titles.
 */
export function callName(name: string, knownAs?: string | null): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const own = words.filter((w) => !isAddressWord(w));
  const parent = words.some((w) => w.toLowerCase().replace(/[^a-z]/g, '') in PARENT);
  if (parent || own.length === 0) return (own.length || !knownAs ? words.join(' ') : knownAs.trim()) || '';
  if (own.length === 1 && own.length < words.length) return words.join(' ');
  return own[0]!;
}

const words = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

export interface ParsedName {
  /** The person's own name words, without titles (lower case). */
  own: string[];
  /** "Bana Ruth": the mother of someone called Ruth. */
  parentOf: { role: 'mother' | 'father'; child: string } | null;
}

/** A name with its titles set aside, and "Bana X" / "Bashi X" read as "mother / father of X". */
export function parseName(name: string): ParsedName {
  const ws = words(name).filter((w) => !TITLES.has(w));
  const at = ws.findIndex((w) => w in PARENT);
  if (at >= 0) {
    const child = ws.slice(at + 1).join(' ');
    return { own: ws.slice(0, at), parentOf: child ? { role: PARENT[ws[at]!]!, child } : null };
  }
  return { own: ws, parentOf: null };
}

/**
 * Lower case, letters only, titles left out, words in a fixed order
 * ("Banda Grace" = "Grace Banda" = "Sr Grace Banda"). "Bana Ruth" keeps its Bana.
 */
export function nameKey(name: string): string {
  return words(name)
    .filter((w) => !TITLES.has(w))
    .sort()
    .join(' ');
}

/** The last 9 digits, so 0977 000 111, +260 977 000 111 and 977000111 match. */
export function phoneKey(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-9) : null;
}

/** Edit distance between two short strings. */
export function distance(a: string, b: string): number {
  const prev: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(up + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

export const pairKey = (x: string, y: string) => (x < y ? `${x}__${y}` : `${y}__${x}`);

/**
 * Pairs that are probably the same person, strongest first:
 *  - same phone number and at least one name word in common;
 *  - the same name (words in any order);
 *  - a very similar name (one or two letters apart) where one of them is a visitor.
 */
export function findDuplicates(people: DupCandidate[], dismissed: ReadonlySet<string> = new Set()): DupPair[] {
  const out: DupPair[] = [];
  // A name that is only a form of respect ("Bana", "Bana Apostle") says nothing about who it is.
  const keys = people.map((p) => {
    const n = parseName(p.name);
    return { p, name: n.own.length || n.parentOf ? nameKey(p.name) : '', phone: phoneKey(p.phone) };
  });
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const x = keys[i]!;
      const y = keys[j]!;
      const key = pairKey(x.p.id, y.p.id);
      if (dismissed.has(key) || !x.name || !y.name) continue;
      let reason: DupReason | null = null;
      const shared = x.name.split(' ').some((w) => w.length > 1 && y.name.split(' ').includes(w));
      if (x.phone && x.phone === y.phone && shared) reason = 'same-phone';
      else if (x.name === y.name) reason = 'same-name';
      else if (
        (x.p.kind === 'visitor' || y.p.kind === 'visitor') &&
        Math.min(x.name.length, y.name.length) >= 6 &&
        distance(x.name, y.name) <= 2
      )
        reason = 'similar-name';
      if (reason) out.push({ a: x.p, b: y.p, reason, key });
    }
  }
  const rank: Record<DupReason, number> = { 'same-phone': 0, 'same-name': 1, 'similar-name': 2 };
  return out.sort((p, q) => rank[p.reason] - rank[q.reason] || p.a.name.localeCompare(q.a.name));
}

export type CheckReason = 'title-only' | 'one-name' | 'parent-of';

export interface NameCheck<P> {
  person: P;
  reason: CheckReason;
  /** What to tell the usher. */
  note: string;
  /** People on the roll this might be (or, for "Bana X", the X it refers to). */
  candidates: P[];
}

const cap = (w: string) => w.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * Names to check, for the ushers: a form of respect alone ("Bana"), one name only
 * ("Kalenga"), or "Bana X" / "Bashi X" (the mother or father of X), each with the
 * people on the roll it might be. Nothing is changed: an usher fixes the name, an
 * Elder merges two records if they are one person.
 */
export function namesToCheck<P extends { id: string; name: string }>(people: readonly P[]): NameCheck<P>[] {
  const parsed = people.map((p) => ({ p, n: parseName(p.name) }));
  const out: NameCheck<P>[] = [];
  for (const { p, n } of parsed) {
    if (n.parentOf) {
      const child = n.parentOf.child.split(' ')[0]!;
      const candidates = parsed.filter((x) => x.p.id !== p.id && !x.n.parentOf && x.n.own[0] === child).map((x) => x.p);
      out.push({
        person: p,
        reason: 'parent-of',
        note: `The ${n.parentOf.role} of ${cap(n.parentOf.child)}: add her or his own name${
          candidates.length ? '; their child may be one of these' : ''
        }.`,
        candidates,
      });
    } else if (!n.own.length) {
      out.push({
        person: p,
        reason: 'title-only',
        note: '“' + p.name.trim() + '” is a form of respect, not a name.',
        candidates: [],
      });
    } else if (n.own.length === 1 && n.own[0]!.length >= 3) {
      const w = n.own[0]!;
      const candidates = parsed
        .filter((x) => x.p.id !== p.id && !x.n.parentOf && x.n.own.length > 1 && x.n.own.includes(w))
        .map((x) => x.p);
      out.push({
        person: p,
        reason: 'one-name',
        note: candidates.length
          ? `Only one name. It may be one of these, or someone else: add the full name.`
          : 'Only one name: add the full name.',
        candidates,
      });
    }
  }
  const rank: Record<CheckReason, number> = { 'title-only': 0, 'one-name': 1, 'parent-of': 2 };
  return out.sort((a, b) => rank[a.reason] - rank[b.reason] || a.person.name.localeCompare(b.person.name));
}

/**
 * People already on the roll that someone about to be added may be: the same phone, the same
 * name in any order, a longer or shorter form of it ("Joel Ngwira", "Joel Banda Ngwira"), or
 * one or two letters different. One name alone says too little. The surest first, three at most.
 */
export function alreadyOnRoll<P extends { id: string; name: string; phone: string | null }>(
  people: readonly P[],
  name: string,
  phone = '',
): { person: P; sure: boolean }[] {
  const own = parseName(name).own;
  const key = nameKey(name);
  const tel = phoneKey(phone);
  const rank = (p: P): number => {
    if (tel && phoneKey(p.phone) === tel) return 0;
    const theirs = parseName(p.name).own;
    if (own.length < 2 || theirs.length < 2) return 9;
    const k = nameKey(p.name);
    if (k === key) return 0;
    const [a, b] = own.length < theirs.length ? [own, theirs] : [theirs, own];
    if (a.every((w) => b.includes(w))) return 1;
    return Math.min(k.length, key.length) >= 8 && distance(k, key) <= 2 ? 2 : 9;
  };
  return people
    .map((person) => ({ person, r: rank(person) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.person.name.localeCompare(b.person.name))
    .slice(0, 3)
    .map(({ person, r }) => ({ person, sure: r === 0 }));
}
