/**
 * The header's sync dot: green when everything is sent, amber while changes
 * wait to be sent (or the phone is offline), red when something needs attention.
 */
export type SyncState = 'synced' | 'waiting' | 'attention';

export const connection = $state<{ online: boolean; sync: SyncState; pending: number }>({
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  sync: 'synced',
  pending: 0,
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => (connection.online = true));
  window.addEventListener('offline', () => (connection.online = false));
}
