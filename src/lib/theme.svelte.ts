/**
 * The look of the app, chosen under More → Look and kept on this phone (it stays when
 * someone signs out: it is not anyone's data). The colours are in src/themes.css.
 */
export const THEME_KEY = 'hmmi:theme';
export const THEMES = [
  { id: 'classic', name: 'Classic', note: 'Blue and white, as before', swatch: ['#1a56a8', '#f5f7fb', '#ffffff'] },
  { id: 'airy', name: 'Light and airy', note: 'Calm and modern', swatch: ['#2743b8', '#f5f6fa', '#e4ecff'] },
  { id: 'warm', name: 'Warm and reverent', note: 'Cream, indigo and gold', swatch: ['#232d7a', '#f7f1e6', '#e9a23b'] },
  { id: 'bold', name: 'Bold and joyful', note: 'Lively and round', swatch: ['#3b35c9', '#f0edff', '#ff7a1a'] },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];
const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

/** Puts the look on the page, and the phone's own bar in the colour of the app's top bar. */
function apply(id: ThemeId) {
  const root = document.documentElement;
  if (id === 'classic') root.removeAttribute('data-theme');
  else root.dataset.theme = id;
  const bar = getComputedStyle(root).getPropertyValue('--c-header-bg').trim();
  if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
}

class Theme {
  id = $state<ThemeId>('classic');
  constructor() {
    const saved = localStorage.getItem(THEME_KEY);
    if (isTheme(saved)) this.id = saved;
    apply(this.id);
    // The phone going dark or light changes the top bar's colour.
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply(this.id));
  }
  set(id: ThemeId) {
    this.id = id;
    localStorage.setItem(THEME_KEY, id);
    apply(id);
  }
}
export const theme = new Theme();
