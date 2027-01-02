<script lang="ts">
  /**
   * Two gentle prompts on Home, each dismissed for good with "Not now":
   *  - notifications are off on this phone: turn them on here, in one tap;
   *  - for Elders and Admins: people invited to the app who have not signed in yet.
   */
  import { collection, onSnapshot } from 'firebase/firestore';
  import { here } from '../../lib/device';
  import { getDb } from '../../lib/firebase';
  import { listeners } from '../../lib/listeners';
  import { enablePush, pushOn, pushSupported } from '../../lib/push';
  import { isAdmin, isElder, type Role, type Tab } from '../../../shared/roles';

  let { roles, ongo }: { roles: Role[]; ongo?: (t: Tab) => void } = $props();

  const KEY = 'hmmi:nudge-off';
  const read = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  let off = $state(read());
  function notNow(what: string) {
    off = [...off, what];
    localStorage.setItem(KEY, JSON.stringify(off));
  }

  // Notifications.
  let push = $state(pushOn());
  let busy = $state(false);
  let said = $state('');
  async function turnOn() {
    busy = true;
    said = await enablePush();
    push = pushOn();
    busy = false;
  }

  // Invited, not yet signed in (Elders read the list; those who have since signed in are left out).
  const stops = listeners();
  let invited = $state(0);
  // svelte-ignore state_referenced_locally
  if (isElder(roles))
    void getDb().then((db) => {
      let pending: string[] = [];
      let users: string[] = [];
      const count = () => (invited = pending.filter((e) => !users.includes(e)).length);
      stops.push(
        onSnapshot(
          collection(db, 'pendingAccess'),
          (s) => ((pending = s.docs.map((d) => d.id)), count()),
          () => {},
        ),
        onSnapshot(
          collection(db, 'users'),
          (s) => (
            (users = s.docs
              .filter((d) => ((d.get('roles') as unknown[] | undefined) ?? []).length)
              .map((d) => String(d.get('email') ?? ''))),
            count()
          ),
          () => {},
        ),
      );
    });
</script>

{#if pushSupported() && !push && !off.includes('push')}
  <section class="nudge" aria-labelledby="nudge-push" data-testid="nudge-push">
    <h3 id="nudge-push">Hear about it on {here}</h3>
    <p>
      Turn on notifications to be told of announcements, and of anything waiting for you: a request to approve, a visit,
      your jobs for an event.
    </p>
    <div class="acts">
      <button type="button" class="btn btn-primary small" disabled={busy} onclick={turnOn}>
        {busy ? 'Turning on…' : 'Turn on notifications'}
      </button>
      <button type="button" class="btn small" onclick={() => notNow('push')}>Not now</button>
    </div>
    {#if said}<p role="status">{said}</p>{/if}
  </section>
{:else if said}
  <p class="nudge done" role="status">{said}</p>
{/if}

{#if invited > 0 && !off.includes(`invited-${invited}`)}
  <section class="nudge" aria-labelledby="nudge-inv" data-testid="nudge-invited">
    <h3 id="nudge-inv">
      {invited}
      {invited === 1 ? 'person' : 'people'} invited to the app {invited === 1 ? 'has' : 'have'} not signed in yet
    </h3>
    <p>
      A reminder on WhatsApp usually does it: it carries the link and the steps.
      {isAdmin(roles) ? '' : 'An Admin sends it, from Admin.'}
    </p>
    <div class="acts">
      {#if isAdmin(roles) && ongo}
        <button type="button" class="btn btn-primary small" onclick={() => ongo('admin')}>Remind them ›</button>
      {/if}
      <button type="button" class="btn small" onclick={() => notNow(`invited-${invited}`)}>Not now</button>
    </div>
  </section>
{/if}

<style>
  .nudge {
    margin: 0 0 0.75rem;
    padding: 0.8rem 1rem;
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .nudge h3 {
    margin: 0 0 0.2rem;
    font-size: var(--text);
  }
  .nudge p {
    margin: 0.2rem 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
</style>
