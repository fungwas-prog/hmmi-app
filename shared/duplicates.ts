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

/** Lower case, letters only, words in a fixed order ("Banda Grace" = "Grace Banda"). */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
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
  const keys = people.map((p) => ({ p, name: nameKey(p.name), phone: phoneKey(p.phone) }));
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
