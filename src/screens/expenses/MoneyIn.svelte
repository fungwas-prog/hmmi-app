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

  // Alike entries show as one, until the person says they are different money.
  let apart = $state<string[]>([]);
  const together = (e: ToConfirm) => e.twins.length > 0 && !apart.includes(e.id);
  const shown = $derived(
    entries.filter((e) => !together(e) || !e.twins.some((t) => t < e.id && entries.some((x) => x.id === t))),
  );

  /** One amount entered twice: confirmed once, and the others set aside. */
  function confirmOnce(e: ToConfirm) {
    const waiting = e.twins.filter((t) => entries.some((x) => x.id === t));
    return e.confirmed.length ? confirm(e, e.confirmed[0]!, [e.id, ...waiting]) : confirm(e, e.id, waiting);
  }

  async function confirm(e: ToConfirm, id = e.id, doubles: string[] = []) {
    error = done = '';
    if (!navigator.onLine) return void (error = 'Confirming needs the internet. Try again when you are online.');
    busy = e.id;
    try {
      if ((await secondsSinceSignIn()) > 540) await confirmIdentity();
      await confirmMoney(id, e.amount, doubles);
      entries = entries.filter((x) => x.id !== e.id && !doubles.includes(x.id));
      done = `${id} confirmed: ${kwacha(e.amount)}${doubles.length ? ', counted once' : ''}`;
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
    <h3 id="in-title">Money received, to confirm: {shown.length}</h3>
    {#if done}<p class="ok" role="status">✓ {done}</p>{/if}
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#each shown as e (e.id)}
      <article data-testid="to-confirm">
        <div class="top">
          <b>
            {e.kind === 'collection' ? `Collection${e.service ? ` · ${e.serviceFix ?? e.service}` : ''}` : 'Receipt'}
          </b>
          <b>{kwacha(e.amount)}</b>
        </div>
        <p class="sub">
          {day(e.date)} · {e.id} · {e.fund} · {e.method}{e.kind === 'collection'
            ? ` · counted by ${e.countedBy ?? '—'}, verified by ${e.verifiedBy ?? '—'}`
            : ''}
        </p>
        {#if e.serviceFix}
          <p class="warn" role="note">
            It was entered as {e.service}, but {day(e.date)} was the {e.serviceFix}: it is put right when you confirm.
          </p>
        {/if}
        {#if together(e)}
          <p class="warn" role="note">
            The same amount is entered {e.twins.length === 1 ? 'twice' : `${e.twins.length + 1} times`}: {[
              e.id,
              ...e.twins,
            ].join(' and ')}{e.confirmed.length ? ` (${e.confirmed.join(', ')} is already confirmed)` : ''}. Was it one
            amount of money?
          </p>
          <div class="buttons">
            <button class="btn btn-primary" disabled={!!busy} onclick={() => confirmOnce(e)}>
              {busy === e.id
                ? 'Confirming…'
                : e.confirmed.length
                  ? 'Yes: set this one aside'
                  : '✓ Yes: confirm it once'}
            </button>
            <button class="btn" disabled={!!busy} onclick={() => (apart = [...apart, e.id, ...e.twins])}>
              No, different money
            </button>
          </div>
        {:else}
          <!-- (The amount is on the button: what is being confirmed is in view at the moment of the tap.) -->
          <button
            class="btn btn-primary"
            disabled={!!busy}
            aria-label="✓ Confirm the amount"
            onclick={() => confirm(e)}
          >
            {busy === e.id ? 'Confirming…' : `✓ Confirm ${kwacha(e.amount)}`}
          </button>
        {/if}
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
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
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
