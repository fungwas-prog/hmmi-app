<script lang="ts">
  /**
   * Money received, waiting to be confirmed by this person: an Elder, a second Treasurer, or
   * whoever the Treasurer named as counting or verifying it. Never who gave.
   */
  import { kwacha, type ToConfirm } from '../../../shared/finance';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import { confirmMoney, moneyToConfirm } from '../../lib/confirm';

  let entries = $state<ToConfirm[]>([]);
  let busy = $state('');
  let sure = $state('');
  let error = $state('');
  let done = $state('');
  const load = async () => (entries = (await moneyToConfirm()) ?? entries);
  void load();

  const day = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });

  async function confirm(e: ToConfirm) {
    error = done = '';
    if (!navigator.onLine) return void (error = 'Confirming needs the internet. Try again when you are online.');
    if (e.twins.length && sure !== e.id) return void (sure = e.id);
    busy = e.id;
    try {
      if ((await secondsSinceSignIn()) > 540) await confirmIdentity();
      await confirmMoney(e.id, e.amount);
      entries = entries.filter((x) => x.id !== e.id);
      done = `${e.id} confirmed: ${kwacha(e.amount)}`;
      sure = '';
    } catch (err) {
      error = `Could not confirm: ${(err as Error).message}`;
    } finally {
      busy = '';
    }
    void load();
  }
</script>

{#if entries.length || done || error}
  <section class="in" aria-labelledby="in-title" data-testid="money-in">
    <h3 id="in-title">Money received, to confirm: {entries.length}</h3>
    {#if done}<p class="ok" role="status">✓ {done}</p>{/if}
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#each entries as e (e.id)}
      <article data-testid="to-confirm">
        <div class="top">
          <b>{e.kind === 'collection' ? `Collection${e.service ? ` · ${e.service}` : ''}` : 'Receipt'}</b>
          <b>{kwacha(e.amount)}</b>
        </div>
        <p class="sub">
          {day(e.date)} · {e.id} · {e.fund} · {e.method}{e.kind === 'collection'
            ? ` · counted by ${e.countedBy ?? '—'}, verified by ${e.verifiedBy ?? '—'}`
            : ''}
        </p>
        {#if e.twins.length}
          <p class="warn" role="note">
            Looks the same as {e.twins.join(', ')}. Check it was not entered twice: a double entry is voided by a
            Treasurer, not confirmed.
          </p>
        {/if}
        <button class="btn btn-primary" disabled={!!busy} onclick={() => confirm(e)}>
          {busy === e.id ? 'Confirming…' : sure === e.id ? 'Not a double: confirm it' : '✓ Confirm the amount'}
        </button>
      </article>
    {/each}
    {#if entries.length}
      <p class="sub">If an amount is wrong, do not confirm it: tell a Treasurer, who voids it and enters it again.</p>
    {/if}
  </section>
{/if}

<style>
  .in {
    display: grid;
    gap: 0.6rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius-lg);
    background: var(--c-surface);
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: var(--text);
  }
  article {
    display: grid;
    gap: 0.35rem;
    justify-items: start;
    padding-top: 0.6rem;
    border-top: 1px solid var(--c-border);
  }
  .top {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    width: 100%;
  }
  .sub {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .warn {
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius);
    background: #fdebd0;
    color: #6b3d00;
    font-size: var(--text-sm);
  }
  .ok {
    color: var(--c-ok);
  }
  .bad {
    color: var(--c-bad);
  }
</style>
