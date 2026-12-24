/**
 * What is the same whoever is being looked at (the departments, the plans now running): read
 * once and kept for a few minutes, so that going through several people's pages does not read
 * it again for each. Kept here, outside any one page, so that it outlasts the page.
 */
import { collection, getDocs, type Firestore } from 'firebase/firestore';
import { isActivePlan } from '../../../shared/planner';

const FOR = 300_000;

let keptDepts: { at: number; all: Promise<Map<string, string>> } | null = null;
/** Department names, by id. */
export function departments(db: Firestore) {
  if (!keptDepts || Date.now() - keptDepts.at > FOR) {
    const kept = {
      at: Date.now(),
      all: getDocs(collection(db, 'departments')).then(
        (d) => new Map(d.docs.map((x) => [x.id, String(x.get('name') ?? '')])),
      ),
    };
    // (A read that failed is not kept: the next page asks again.)
    kept.all.catch(() => keptDepts === kept && (keptDepts = null));
    keptDepts = kept;
  }
  return keptDepts.all;
}

let keptPlans: { at: number; day: string; all: Promise<{ id: string; title: string }[]> } | null = null;
/** The events and projects now running. */
export function activePlans(db: Firestore, today: string) {
  if (!keptPlans || keptPlans.day !== today || Date.now() - keptPlans.at > FOR) {
    const kept = {
      at: Date.now(),
      day: today,
      all: getDocs(collection(db, 'plans')).then((s) =>
        s.docs
          .filter(
            (p) =>
              p.get('status') !== 'cancelled' &&
              isActivePlan(
                { kind: p.get('kind') ?? 'event', date: p.get('date') ?? '', status: p.get('status') },
                today,
              ),
          )
          .map((p) => ({ id: p.id, title: String(p.get('title') ?? '') })),
      ),
    };
    kept.all.catch(() => keptPlans === kept && (keptPlans = null));
    keptPlans = kept;
  }
  return keptPlans.all;
}
