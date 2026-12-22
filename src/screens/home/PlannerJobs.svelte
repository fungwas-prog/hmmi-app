<script lang="ts">
  /** This person's own planner cards, for Home's "Waiting for you" (loaded after the page itself). */
  import { onDestroy, untrack } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { CardsData } from '../../lib/data/cards.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { answerOf, hasPeople, liveDates, namesOn, overdueSince } from '../../../shared/cards';
  import { isActivePlan } from '../../../shared/planner';
  import type { PlannerJob } from '../../../shared/waiting';
  import type { Role } from '../../../shared/roles';

  let {
    uid,
    roles,
    personId,
    onjobs,
  }: { uid: string; roles: Role[]; personId: string; onjobs: (jobs: PlannerJob[]) => void } = $props();

  let data = $state<CardsData | null>(null);
  let gone = false;
  untrack(() =>
    Promise.all([getDb(), syncFor(uid)]).then(([db, sync]) => {
      if (!gone) data = new CardsData(db, sync, uid, roles, personId, '', true);
    }),
  );
  onDestroy(() => {
    gone = true;
    data?.close();
  });

  const today = churchDate(Date.now());
  const jobs = $derived.by((): PlannerJob[] => {
    if (!data || !personId) return [];
    return data.plans
      .filter((p) => data!.access(p).see && isActivePlan(p, today))
      .flatMap((p) => {
        const tree = data!.treeFor(p);
        return tree.cards
          .filter((c) => !c.done && tree.perm(c.id).see && namesOn(c).some((x) => x.personId === personId))
          .map((c) => {
            const said = answerOf(c, personId);
            return {
              title: hasPeople(c.type) ? c.title : (tree.path(c.id).at(-1)?.title ?? c.title),
              plan: p.title,
              ask: said === '' || said === 'Awaiting reply',
              late: overdueSince(c, tree, today),
              next: liveDates(c, tree).find((x) => x.date >= today)?.date ?? (p.kind === 'event' ? p.date : ''),
            };
          });
      });
  });
  $effect(() => onjobs(jobs));
</script>
