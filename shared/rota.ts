/**
 * Suggests who could serve at the next service: people from the department's list, and those
 * who have done it before, the one who served longest ago first. An Elder checks the names
 * before saving; nothing is put on the rota by itself.
 */
import { DUTY_ROLES } from './duties.js';

/** The department whose people do a duty, by its name. */
const DEPT: Record<string, RegExp> = {
  'Worship leader': /choir|worship|praise|music/i,
  Ushers: /usher/i,
  Deacons: /deacon/i,
  'Sound & media': /media|sound|p\.?\s?a\.?\b/i,
};
/** How many are usually needed, until an earlier rota says otherwise. */
const USUAL: Record<string, number> = { Ushers: 2, Deacons: 2 };

export interface PastRota {
  date: string;
  duties: Record<string, string>;
}

export const namesIn = (s: string | undefined) =>
  (s ?? '')
    .split(/[,;&/\n]+|\sand\s/)
    .map((x) => x.trim())
    .filter(Boolean);
const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Names for each duty not in `set`. Duties with nobody to suggest are left out. */
export function suggestRota(
  past: readonly PastRota[],
  departments: Readonly<Record<string, readonly string[]>>,
  set: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const rotas = [...past].sort((a, b) => b.date.localeCompare(a.date));
  const used = new Set(Object.values(set).flatMap(namesIn).map(key));
  const out: Record<string, string> = {};
  for (const role of DUTY_ROLES) {
    if (set[role]?.trim()) continue;
    const done = rotas.map((r) => namesIn(r.duties[role]));
    const served = done.filter((n) => n.length);
    const listed = DEPT[role]
      ? Object.entries(departments)
          .filter(([d]) => DEPT[role]!.test(d))
          .flatMap(([, n]) => n)
      : [];
    const pool = [...new Map([...listed, ...served.flat()].map((n) => [key(n), n])).values()].filter(
      (n) => !used.has(key(n)),
    );
    // How long since each served (never: longest).
    const ago = (n: string) => {
      const i = done.findIndex((d) => d.some((x) => key(x) === key(n)));
      return i < 0 ? Infinity : i;
    };
    const order = new Map(pool.map((n, i) => [n, i]));
    const want = served[0]?.length ?? USUAL[role] ?? 1;
    const names = pool
      .sort((a, b) => (ago(a) === ago(b) ? order.get(a)! - order.get(b)! : ago(b) > ago(a) ? 1 : -1))
      .slice(0, want);
    if (!names.length) continue;
    names.forEach((n) => used.add(key(n)));
    out[role] = names.join(', ');
  }
  return out;
}
