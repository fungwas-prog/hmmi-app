/** The Register's summaries: each person's and family's trend, and the weekly totals. */

export type Trend = 'up' | 'down' | 'steady';

/**
 * Coming more, less or about the same: the later half of the weeks against the earlier
 * half (oldest first). Needs at least four weeks; a change of a third or more counts.
 */
export function trendOf(came: readonly boolean[]): Trend | null {
  if (came.length < 4) return null;
  const half = Math.floor(came.length / 2);
  const rate = (xs: readonly boolean[]) => xs.filter(Boolean).length / Math.max(1, xs.length);
  const diff = rate(came.slice(came.length - half)) - rate(came.slice(0, half));
  if (diff > 0.34) return 'up';
  if (diff < -0.34) return 'down';
  return 'steady';
}

export const TREND_LABEL: Record<Trend, string> = {
  up: '↗ coming more often',
  down: '↘ coming less often',
  steady: '→ steady',
};

export interface FamilyGroup<P> {
  id: string | null;
  name: string;
  people: P[];
}

/** People grouped by family (families by name, people without one last as “No family”). */
export function byFamily<P extends { familyId: string | null; name: string }>(
  people: readonly P[],
  familyNames: ReadonlyMap<string, string>,
): FamilyGroup<P>[] {
  const groups = new Map<string | null, P[]>();
  for (const p of people) {
    const id = p.familyId && familyNames.has(p.familyId) ? p.familyId : null;
    groups.set(id, [...(groups.get(id) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([id, ps]) => ({
      id,
      name: id ? familyNames.get(id)! : 'No family',
      people: [...ps].sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name)));
}

/** The note sent to the visitation team for someone who has stopped coming. */
export function missedNote(name: string, meeting: string, weeks: number, lastSeen: string | null): string {
  const last = lastSeen
    ? ` Last came the week of ${new Date(`${lastSeen}T12:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })}.`
    : '';
  return `${name} has not been at the ${meeting} for the last ${weeks} weeks.${last} Please call or visit.`;
}
