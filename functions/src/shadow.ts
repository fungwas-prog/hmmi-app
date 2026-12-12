/**
 * Shadow Sabbath (Phase 5): Version 55's roll for a day against what ushers recorded
 * in 2.0 the same day. The gate is that they match, service by service.
 */
export interface Mark {
  serviceId: string;
  personId: string;
  state: 'present' | 'away' | string;
}

export interface ServiceComparison {
  serviceId: string;
  v55: number;
  v2: number;
  matched: number;
  /** Present or away in Version 55, not recorded in 2.0. */
  onlyV55: Mark[];
  /** Recorded in 2.0, not in Version 55. */
  onlyV2: Mark[];
  /** Recorded in both, but present in one and away in the other. */
  differ: { personId: string; v55: string; v2: string }[];
}

/** Compares two rolls; marks are keyed by service and person. Services sorted by id. */
export function compareRolls(v55: Mark[], v2: Mark[]): { services: ServiceComparison[]; match: boolean } {
  const key = (m: Mark) => `${m.serviceId}\u0000${m.personId}`;
  const a = new Map(v55.map((m) => [key(m), m]));
  const b = new Map(v2.map((m) => [key(m), m]));
  const services = new Map<string, ServiceComparison>();
  const svc = (id: string) => {
    let s = services.get(id);
    if (!s) services.set(id, (s = { serviceId: id, v55: 0, v2: 0, matched: 0, onlyV55: [], onlyV2: [], differ: [] }));
    return s;
  };
  for (const [k, m] of a) {
    const s = svc(m.serviceId);
    s.v55++;
    const other = b.get(k);
    if (!other) s.onlyV55.push(m);
    else if (other.state !== m.state) s.differ.push({ personId: m.personId, v55: m.state, v2: other.state });
    else s.matched++;
  }
  for (const [k, m] of b) {
    const s = svc(m.serviceId);
    s.v2++;
    if (!a.has(k)) s.onlyV2.push(m);
  }
  const list = [...services.values()].sort((x, y) => x.serviceId.localeCompare(y.serviceId));
  return { services: list, match: list.every((s) => !s.onlyV55.length && !s.onlyV2.length && !s.differ.length) };
}
