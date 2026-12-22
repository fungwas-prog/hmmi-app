/**
 * Visits and calls (Version 55's Care → Visits): who to visit, and why.
 *  - asked for a visit (an open visit request);
 *  - reported sick, or away for a funeral, in the last two weeks;
 *  - a first-time visitor in the last two weeks;
 *  - a member not seen for three weeks or more, who did come in the last six months
 *    (people away much longer are in the Register's "missed" list instead).
 * Someone with a visit already planned is left out.
 */
import { addDays } from './attendance.js';
import type { IconName } from './icons.js';

export type How = 'home' | 'phone' | 'whatsapp' | 'hospital' | 'church';
export const HOW: Record<How, { icon: IconName; label: string }> = {
  home: { icon: 'home', label: 'Home visit' },
  phone: { icon: 'call', label: 'Phone call' },
  whatsapp: { icon: 'chat', label: 'WhatsApp' },
  hospital: { icon: 'hospital', label: 'Hospital visit' },
  church: { icon: 'church', label: 'Meet at church' },
};

export type Outcome = 'visited' | 'called' | 'not-reached';
export const OUTCOME: Record<Outcome, string> = {
  visited: 'Visited',
  called: 'Called',
  'not-reached': 'Not reached',
};

export interface RollPerson {
  id: string;
  name: string;
  kind: 'member' | 'visitor';
  status: string;
}

export interface Mark {
  personId: string;
  date: string;
  state: string;
  reason?: string | null;
}

export interface ToVisit {
  personId: string;
  name: string;
  reason: string;
  /** Lower comes first. */
  rank: number;
  requestId?: string;
}

export function whoToVisit(
  people: RollPerson[],
  marks: Mark[],
  visitRequests: { id: string; personId: string; name: string | null }[],
  planned: Set<string>,
  today: string,
): ToVisit[] {
  const out = new Map<string, ToVisit>();
  const name = new Map(people.map((p) => [p.id, p.name]));
  const add = (v: ToVisit) => {
    if (planned.has(v.personId)) return;
    const cur = out.get(v.personId);
    if (!cur || v.rank < cur.rank) out.set(v.personId, v);
  };
  for (const r of visitRequests)
    add({
      personId: r.personId,
      name: name.get(r.personId) ?? r.name ?? 'A member (name not given)',
      reason: 'Asked for a visit',
      rank: 0,
      requestId: r.id,
    });

  const twoWeeks = addDays(today, -14);
  const lastPresent = new Map<string, string>();
  const firstPresent = new Map<string, string>();
  for (const m of marks) {
    if (m.state === 'present') {
      if ((lastPresent.get(m.personId) ?? '') < m.date) lastPresent.set(m.personId, m.date);
      if ((firstPresent.get(m.personId) ?? '9999') > m.date) firstPresent.set(m.personId, m.date);
    } else if (m.state === 'away' && m.date >= twoWeeks && (m.reason === 'Sick' || m.reason === 'Funeral'))
      add({
        personId: m.personId,
        name: name.get(m.personId) ?? '—',
        reason: m.reason === 'Sick' ? 'Reported sick' : 'Away for a funeral',
        rank: 1,
      });
  }
  const threeWeeks = addDays(today, -21);
  const sixMonths = addDays(today, -182);
  for (const p of people) {
    if (p.status !== 'active') continue;
    const last = lastPresent.get(p.id);
    if (p.kind === 'visitor') {
      const first = firstPresent.get(p.id);
      if (first && first >= twoWeeks) add({ personId: p.id, name: p.name, reason: 'First-time visitor', rank: 2 });
      continue;
    }
    if (last && last < threeWeeks && last >= sixMonths) {
      const weeks = Math.floor((Date.parse(today) - Date.parse(last)) / (7 * 86400000));
      add({ personId: p.id, name: p.name, reason: `Not seen for ${weeks} weeks`, rank: 3 + 1 / weeks });
    }
  }
  return [...out.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}
