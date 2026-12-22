<script lang="ts">
  /** This person's own planner cards, for Home's "Waiting for you" (loaded after the page itself). */
  import { onDestroy, untrack } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { CardsData } from '../../lib/data/cards.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { jobsOf, type MyJob } from '../../../shared/cards';
  import { isActivePlan } from '../../../shared/planner';
  import type { Role } from '../../../shared/roles';

  let {
    uid,
    roles,
    personId,
    onjobs,
  }: { uid: string; roles: Role[]; personId: string; onjobs: (jobs: MyJob[]) => void } = $props();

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
  const jobs = $derived(
    data && personId
      ? data.plans
          .filter((p) => data!.access(p).see && isActivePlan(p, today))
          .flatMap((p) => jobsOf(data!.treeFor(p), p, personId, today))
      : [],
  );
  $effect(() => onjobs(jobs));
</script>
