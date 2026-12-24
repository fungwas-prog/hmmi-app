/**
 * The phone's Back button, everywhere. Whatever opens over where one was (another screen, a
 * dialog, a card's page, a hymn) is a "layer": it adds a step to the browser's history, and
 * Back closes the layer on top, not the app. Closed by its own button, a layer takes its step
 * away again, so Back never has to be pressed twice.
 */
interface Layer {
  id: number;
  close: () => void;
  /** Its step is in the history (a step waits its turn while one is being taken away). */
  pushed: boolean;
  /** Closed while something else was still open over it: it goes when that does. */
  dead: boolean;
}
const stack: Layer[] = [];
let seq = 0;
// History moves take a moment: what is asked meanwhile waits, so that steps stay in order.
let moving = false;
const waiting: (() => void)[] = [];

function run(f: () => void) {
  if (moving) waiting.push(f);
  else f();
}
// (Should the browser not report a step taken away, as when there was none left to take,
// nothing is left waiting for it.)
let giveUp: ReturnType<typeof setTimeout> | undefined;
function away(steps: number) {
  moving = true;
  history.go(-steps);
  clearTimeout(giveUp);
  giveUp = setTimeout(() => moving && settled(), 600);
}
function settled() {
  clearTimeout(giveUp);
  moving = false;
  while (!moving && waiting.length) waiting.shift()!();
}

/** Something has opened: Back will call `close`. Returns its number, to give to `closed`. */
export function opened(close: () => void): number {
  const layer: Layer = { id: ++seq, close, pushed: false, dead: false };
  stack.push(layer);
  run(() => {
    // (Closed again before its turn came: no step to add.)
    if (layer.dead || !stack.includes(layer)) return;
    history.pushState({ hmmiBack: layer.id }, '');
    layer.pushed = true;
  });
  return layer.id;
}

/**
 * It was closed by the screen itself (its own button, or its screen was left): its step is
 * taken away. If something else is still open over it, it waits and goes when that does.
 */
export function closed(id: number) {
  const layer = stack.find((l) => l.id === id);
  if (!layer) return; // Back closed it already.
  layer.dead = true;
  sweep();
}

/** Takes away the steps of what is closed and now on top. */
function sweep() {
  let steps = 0;
  while (stack.at(-1)?.dead) if (stack.pop()!.pushed) steps++;
  if (!steps) return;
  run(() => away(steps));
}

/** Whether this layer is the one Back would close now. */
export const onTop = (id: number) => stack.at(-1)?.id === id;

if (typeof window !== 'undefined')
  window.addEventListener('popstate', (e: PopStateEvent) => {
    // A step we took away ourselves.
    if (moving) return settled();
    const top = stack.pop();
    if (top) {
      top.close();
      return sweep();
    }
    // A step left from before the page was loaded again (nothing is open for it now): passed
    // over, so that Back is not pressed for nothing.
    if (e.state && typeof e.state === 'object' && 'hmmiBack' in e.state) history.back();
  });
