/**
 * The header's sync dot. Phase 0 shows only whether the phone is online;
 * Phase 1's sync engine adds "items waiting" (amber) and "needs attention" (red).
 */
export type SyncState = 'synced' | 'waiting' | 'attention';

export const connection = $state<{ online: boolean; sync: SyncState }>({
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  sync: 'synced',
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => (connection.online = true));
  window.addEventListener('offline', () => (connection.online = false));
}
