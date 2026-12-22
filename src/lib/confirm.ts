// Money received that this person may confirm (see functions/src/confirm.ts).
import type { ToConfirm } from '../../shared/finance';
import { getFns } from './firebase';

/** What is waiting for this person; null when it cannot be asked now (no signal). */
export async function moneyToConfirm(): Promise<ToConfirm[] | null> {
  if (!navigator.onLine) return null;
  try {
    const { httpsCallable } = await import('firebase/functions');
    const r = await httpsCallable<unknown, { entries: ToConfirm[] }>(await getFns(), 'moneyToConfirm')({});
    return r.data.entries;
  } catch {
    return null;
  }
}

/** `doubles`: the same money entered again, set aside in the same step. */
export async function confirmMoney(id: string, amount: number, doubles: string[] = []): Promise<void> {
  const { httpsCallable } = await import('firebase/functions');
  await httpsCallable(await getFns(), 'confirmMoney')({ id, amount, doubles });
}
