/**
 * Swipe a row to the right to act on it (Check-In: check the person in). The row fills with
 * green from the left as the finger moves; let go past the mark and it is done. Up-and-down
 * movement scrolls the page as usual. Touch only: a mouse uses the button.
 */
export interface Swipe {
  enabled: boolean;
  on: () => void;
}
const GO = 96;

export function swipe(node: HTMLElement, opts: Swipe) {
  let o = opts;
  let x0 = 0;
  let y0 = 0;
  let state: 'idle' | 'maybe' | 'swiping' = 'idle';
  const paint = (dx: number) => {
    node.style.setProperty('--swipe', `${Math.max(0, dx)}px`);
    node.classList.toggle('swipe-go', dx >= GO);
  };
  const reset = () => {
    state = 'idle';
    node.classList.remove('swiping', 'swipe-go');
    node.style.removeProperty('--swipe');
  };
  function start(e: TouchEvent) {
    if (!o.enabled || e.touches.length !== 1) return;
    // A press on a button in the row is a tap, not the start of a swipe.
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    x0 = e.touches[0]!.clientX;
    y0 = e.touches[0]!.clientY;
    state = 'maybe';
  }
  function move(e: TouchEvent) {
    if (state === 'idle') return;
    const dx = e.touches[0]!.clientX - x0;
    const dy = e.touches[0]!.clientY - y0;
    if (state === 'maybe') {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return reset();
      if (dx > 12 && dx > Math.abs(dy) * 1.5) {
        state = 'swiping';
        node.classList.add('swiping');
      } else return;
    }
    paint(dx);
  }
  function end(e: TouchEvent) {
    const done = state === 'swiping' && e.changedTouches[0]!.clientX - x0 >= GO;
    reset();
    if (done) o.on();
  }
  node.addEventListener('touchstart', start, { passive: true });
  node.addEventListener('touchmove', move, { passive: true });
  node.addEventListener('touchend', end);
  node.addEventListener('touchcancel', reset);
  return {
    update(next: Swipe) {
      o = next;
    },
    destroy() {
      node.removeEventListener('touchstart', start);
      node.removeEventListener('touchmove', move);
      node.removeEventListener('touchend', end);
      node.removeEventListener('touchcancel', reset);
    },
  };
}
