// Asks the server to bring a project's gifts and spending up to date (see functions/src/projects.ts).
import { getFns } from './firebase';
import type { PlanSummary } from '../../shared/planner';

/**
 * After a money action: `wait` is the record just written (and `status` the state it
 * should be in), which may still be in this phone's outbox; the server is asked again until it has arrived.
 */
export function refreshProject(planId: string, wait?: string, status?: string): Promise<boolean> {
  return (async () => {
    const { httpsCallable } = await import('firebase/functions');
    const call = httpsCallable<unknown, { retry?: boolean; ok?: boolean }>(await getFns(), 'refreshProject');
    for (const pause of wait ? [800, 2500, 6000, 15000, 40000] : [0]) {
      await new Promise((r) => setTimeout(r, pause));
      if (!navigator.onLine) continue;
      const r = await call({ planId, wait, status }).catch(() => ({ data: { retry: true, ok: false } }));
      if (!r.data.retry) return !!r.data.ok;
    }
    return false;
  })();
}

/**
 * Asks the server to bring a plan's summary (on the Planner list and Home) up to date.
 * `matches` says whether the server's answer counts the tasks this phone has; changes still
 * in the outbox may not have arrived yet, so it asks again a few times.
 */
export async function refreshPlanSummary(planId: string, matches: (s: PlanSummary) => boolean): Promise<void> {
  const { httpsCallable } = await import('firebase/functions');
  const call = httpsCallable<unknown, { summary?: PlanSummary | null }>(await getFns(), 'refreshPlanSummary');
  for (const pause of [0, 5000, 15000, 40000]) {
    await new Promise((r) => setTimeout(r, pause));
    if (!navigator.onLine) continue;
    const r = await call({ planId }).catch(() => null);
    if (!r || !r.data.summary || matches(r.data.summary)) return;
  }
}
