<script lang="ts">
  import { onDestroy } from 'svelte';
  import { doc, getDoc } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { CareData } from '../../lib/data/care.svelte';
  import { VisitsData } from '../../lib/data/visits.svelte';
  import { isCare, type Role } from '../../../shared/roles';
  import Care from './Care.svelte';

  let { uid, roles, personId, name }: { uid: string; roles: Role[]; personId: string; name: string } = $props();
  let data: CareData | null = null;
  let visits: VisitsData | null = null;
  let myName = '';

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    myName = name;
    // The name on the member record, as the team knows the person.
    const named = getDoc(doc(db, 'people', personId))
      .then((d) => {
        if (d.get('name')) myName = String(d.get('name'));
      })
      .catch(() => {});
    data = new CareData(db, sync, uid, roles, personId, () => myName, named);
    // The visitation team and Elders plan visits and calls.
    if (isCare(roles)) visits = new VisitsData(db, sync, roles);
    return { data, visits };
  }
  const ready = load();
  onDestroy(() => {
    data?.close();
    visits?.close();
  });
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening Care…</p>
{:then { data, visits }}
  <Care {data} {visits} />
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
    margin: 2rem auto;
  }
</style>
