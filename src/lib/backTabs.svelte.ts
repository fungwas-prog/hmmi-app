import { onDestroy, untrack } from 'svelte';
import { closed, opened } from './back';

/**
 * The tabs inside a screen (Finance's Receipts and Payments, Admin's parts, …) and the phone's
 * Back: each tab gone to is a step, so Back returns to the tab one was on before, and only
 * then leaves the screen. Going back to that tab by tapping it takes the step away again, so
 * going to and fro between two tabs does not pile steps up.
 *
 * Called once while the screen is set up, with how to read the tab and how to set it.
 */
export function backTabs<T>(get: () => T, set: (v: T) => void) {
  let now = untrack(get);
  let steps: { id: number; was: T }[] = [];
  // (A change Back made itself is not a step.)
  let byBack = false;
  $effect(() => {
    const next = get();
    untrack(() => {
      if (next === now) return;
      const was = now;
      now = next;
      if (byBack) return void (byBack = false);
      const last = steps.at(-1);
      if (last && last.was === next) {
        steps = steps.slice(0, -1);
        return closed(last.id);
      }
      const id = opened(() => {
        steps = steps.filter((s) => s.id !== id);
        if (get() === was) return;
        byBack = true;
        set(was);
      });
      steps = [...steps, { id, was }];
    });
  });
  onDestroy(() => {
    for (const s of steps) closed(s.id);
    steps = [];
  });
}
