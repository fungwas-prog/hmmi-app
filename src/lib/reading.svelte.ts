/**
 * Reading mode (the Bible and hymns): while it is on, scrolling down through the words puts the
 * bars away (the chapter bar, the player, the tabs); scrolling back up a little brings them
 * back, as does a tap on the words where the page allows it. Off unless the reader turns it on;
 * kept on this phone.
 */
const KEY = 'hmmi:reading-mode';

class ReadingMode {
  on = $state(localStorage.getItem(KEY) === '1');
  toggle = () => {
    this.on = !this.on;
    localStorage.setItem(KEY, this.on ? '1' : '0');
    if (!this.on) show();
  };
}
export const readingMode = new ReadingMode();

const show = () => document.body.classList.remove('immerse');

/** On the words of a page: follows the scroll while reading mode is on. `tap`: a tap toggles the bars. */
export function immerse(node: HTMLElement, tap = false) {
  let last = scrollY;
  function scrolled() {
    const y = scrollY;
    if (!readingMode.on) return void (last = y);
    if (y > last + 12 && y > 160) document.body.classList.add('immerse');
    else if (y < last - 12 || y < 80) show();
    if (Math.abs(y - last) > 12) last = y;
  }
  function tapped(e: MouseEvent) {
    if (!tap || !readingMode.on || (e.target as HTMLElement).closest('button, a, input, select, label')) return;
    document.body.classList.toggle('immerse');
  }
  addEventListener('scroll', scrolled, { passive: true });
  node.addEventListener('click', tapped);
  return {
    destroy() {
      removeEventListener('scroll', scrolled);
      node.removeEventListener('click', tapped);
      show();
    },
  };
}
