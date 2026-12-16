// Asks the server to bring a project's gifts and spending up to date (see functions/src/projects.ts).
import { getFns } from './firebase';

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
