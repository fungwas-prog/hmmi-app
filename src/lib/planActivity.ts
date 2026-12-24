// A Planner event's activity for Check-In (activities/plan-<planId>), kept in step with
// the plan's name, date and times. Projects have none.
import type { SyncEngine } from './sync/engine';
import { planActivityId } from '../../shared/activities';

export interface PlanForActivity {
  id: string;
  kind?: string;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  /** Who has which job at it, by person (see doorJobs in shared/cards.ts). */
  jobs?: Record<string, string>;
}

export async function syncPlanActivity(sync: SyncEngine, p: PlanForActivity) {
  if (p.kind === 'project' || !p.title.trim() || !p.date) return;
  const id = planActivityId(p.id);
  await sync.submit({
    path: `activities/${id}`,
    data: {
      name: p.title.trim().slice(0, 80),
      slug: id,
      date: p.date,
      startTime: p.startTime || null,
      endTime: p.endTime || null,
      planId: p.id,
      ...(p.jobs && Object.keys(p.jobs).length ? { jobs: p.jobs } : {}),
    },
    byFields: ['by'],
    stamp: ['at'],
    label: `Check-In: ${p.title.trim()}`,
  });
}
