<script lang="ts">
  import Icon from './Icon.svelte';
  /**
   * A programme (order of service) laid out to print or show: the church's logo and
   * name, the event, and each item with its time and who leads it. Opens over the
   * app; Print prints only the sheet (or saves it as a PDF).
   */
  import { onDestroy, onMount } from 'svelte';

  let {
    title,
    date,
    startTime = null,
    endTime = null,
    location = null,
    theme = null,
    items,
    onclose,
  }: {
    title: string;
    date: string;
    startTime?: string | null;
    endTime?: string | null;
    location?: string | null;
    theme?: string | null;
    items: { time: string | null; item: string; who: string | null }[];
    onclose: () => void;
  } = $props();

  // While it is open, printing shows the sheet alone.
  onMount(() => document.documentElement.classList.add('print-sheet'));
  onDestroy(() => document.documentElement.classList.remove('print-sheet'));

  const day = $derived(
    new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  );
</script>

<div class="sheet-portal" role="dialog" aria-modal="true" aria-label="Programme: {title}">
  <div class="tools">
    <button class="btn" onclick={onclose}>‹ Back</button>
    <button class="btn btn-primary" onclick={() => window.print()}>
      <Icon name="print" size={18} /> Print or save as PDF
    </button>
  </div>
  <article class="sheet" data-testid="programme-sheet">
    <div class="top">
      <img src="/logo-256.png" alt="HMMI logo" width="96" height="96" />
      <div>
        <p class="church">Heavenly Messengers Ministries Int'l</p>
        <p class="place">Solwezi, Zambia</p>
      </div>
    </div>
    <div class="band">
      <p class="kicker">Programme</p>
      <h1>{title}</h1>
      <p class="when">
        {day}{startTime ? ` · ${startTime}${endTime ? ` – ${endTime}` : ''}` : ''}{location ? ` · ${location}` : ''}
      </p>
      {#if theme}<p class="theme">“{theme}”</p>{/if}
    </div>
    <ol class="items">
      {#each items as it, i (i)}
        <li>
          <span class="time">{it.time ?? ''}</span>
          <span class="dot" aria-hidden="true"></span>
          <span class="what">
            <b>{it.item}</b>
            {#if it.who}<span class="who">{it.who}</span>{/if}
          </span>
        </li>
      {/each}
    </ol>
    <footer>“Go ye into all the world, and preach the gospel to every creature.” — Mark 16:15</footer>
  </article>
</div>

<style>
  .sheet-portal {
    position: fixed;
    inset: 0;
    z-index: 100;
    overflow-y: auto;
    background: #e9edf4;
    padding: 1rem 0.75rem 3rem;
  }
  .tools {
    max-width: 44rem;
    margin: 0 auto 0.75rem;
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .sheet {
    max-width: 44rem;
    margin: 0 auto;
    background: #fff;
    color: #1b1f24;
    border-radius: 12px;
    box-shadow: 0 4px 24px rgb(0 0 0 / 0.12);
    overflow: hidden;
    font-family: Georgia, 'Times New Roman', serif;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.25rem 1.5rem 0.75rem;
  }
  .church {
    margin: 0;
    font-family: system-ui, sans-serif;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #1a56a8;
    font-size: 1.05rem;
  }
  .place {
    margin: 0.1rem 0 0;
    font-family: system-ui, sans-serif;
    color: #5b6575;
    font-size: 0.9rem;
  }
  .band {
    background: linear-gradient(135deg, #1a56a8, #123d78);
    color: #fff;
    padding: 1.25rem 1.5rem;
    text-align: center;
    border-top: 4px solid #f0b429;
    border-bottom: 4px solid #f0b429;
  }
  .kicker {
    margin: 0;
    font-family: system-ui, sans-serif;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    font-size: 0.8rem;
    opacity: 0.85;
  }
  h1 {
    margin: 0.3rem 0;
    font-size: clamp(1.5rem, 5vw, 2.2rem);
  }
  .when {
    margin: 0;
    font-family: system-ui, sans-serif;
  }
  .theme {
    margin: 0.5rem 0 0;
    font-style: italic;
    color: #ffe9a8;
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 1.25rem 1.5rem 0.5rem;
  }
  .items li {
    display: grid;
    grid-template-columns: 4rem 1rem 1fr;
    align-items: start;
    padding: 0.45rem 0;
    border-bottom: 1px dotted #c9d3e3;
    break-inside: avoid;
  }
  .time {
    font-family: system-ui, sans-serif;
    font-weight: 700;
    color: #1a56a8;
    font-variant-numeric: tabular-nums;
    padding-top: 0.1rem;
  }
  .dot {
    width: 0.55rem;
    height: 0.55rem;
    margin-top: 0.45rem;
    border-radius: 50%;
    background: #f0b429;
  }
  .what {
    display: grid;
  }
  .what b {
    font-size: 1.08rem;
  }
  .who {
    font-family: system-ui, sans-serif;
    color: #5b6575;
    font-size: 0.92rem;
  }
  footer {
    padding: 0.9rem 1.5rem 1.25rem;
    text-align: center;
    font-style: italic;
    color: #5b6575;
    font-size: 0.9rem;
  }
  @media print {
    :global(html.print-sheet body *) {
      visibility: hidden;
    }
    .sheet-portal,
    .sheet-portal :global(*) {
      visibility: visible;
    }
    .sheet-portal {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: auto;
      background: #fff;
      padding: 0;
      overflow: visible;
    }
    .tools {
      display: none;
    }
    .sheet {
      box-shadow: none;
      border-radius: 0;
      max-width: none;
    }
    .band {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  }
</style>
