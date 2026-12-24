import { onDestroy } from 'svelte';

type Stop = () => void;

/**
 * The live readings a page keeps open (Firestore listeners), let go when the page is left.
 * A reading can only be opened once the database is ready, which takes a moment: if the page
 * has been left by then, a reading added late is let go at once, so none is left behind.
 *
 * Called once while the page is set up: `const stops = listeners()`, then
 * `stops.push(onSnapshot(…))` or `stops.one = onSnapshot(…)`. `clear()` lets go of them all,
 * for a page that opens new ones when what it shows changes.
 */
export function listeners() {
  let all: Stop[] = [];
  let gone = false;
  const api = {
    push(...stops: Stop[]) {
      if (gone) stops.forEach((s) => s());
      else all.push(...stops);
    },
    set one(stop: Stop) {
      api.push(stop);
    },
    clear() {
      const had = all;
      all = [];
      had.forEach((s) => s());
    },
    /** Whether the page has been left. */
    get gone() {
      return gone;
    },
  };
  onDestroy(() => {
    gone = true;
    api.clear();
  });
  return api;
}
