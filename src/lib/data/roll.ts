/**
 * Whether a snapshot of the roll can be shown. The phone's offline copy is only shown
 * once this phone has had the whole roll from the server at least once: before that,
 * the copy may hold just a few people (Home reads the person's own record), and a list
 * of one would mislead an usher. Signing out removes the mark with the rest of the data.
 */
import type { QuerySnapshot } from 'firebase/firestore';

const KEY = 'hmmi:roll-synced';

export function rollUsable(snap: QuerySnapshot): boolean {
  if (!snap.metadata.fromCache) {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Private mode: show it anyway.
    }
    return true;
  }
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}
