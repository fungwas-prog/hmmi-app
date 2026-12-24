// Who has said they are away, and when: read once by the pages that need it (the Register,
// Check-In, Care, the duty rota, a person's page). The Planner keeps its own, live.
import { collection, getDocs } from 'firebase/firestore';
import { awayTimes, type Away } from '../../../shared/away';
import { getDb } from '../firebase';

let cached: { at: number; all: Promise<Record<string, Away[]>> } | null = null;

/** Everyone's times away, by person (kept for a minute; empty when it cannot be read). */
export function loadAway(): Promise<Record<string, Away[]>> {
  if (cached && Date.now() - cached.at < 60_000) return cached.all;
  const all = getDb()
    .then((db) => getDocs(collection(db, 'away')))
    .then((snap) => Object.fromEntries(snap.docs.map((d) => [d.id, awayTimes(d.data())])))
    .catch(() => ({}) as Record<string, Away[]>);
  cached = { at: Date.now(), all };
  return all;
}
