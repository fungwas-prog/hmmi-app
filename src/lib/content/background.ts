// Background downloads (blueprint: "fetched in the background over Wi-Fi"): on Wi-Fi,
// with Data Saver off, the app quietly saves every hymn tune and the Bible translation
// in use, so both work offline. At most once a day; it can be turned off (Hymns → Music).
import type { Translation } from '../../../shared/bible';

const LAST = 'hmmi:bg-download';
export const AUTO_KEY = 'hmmi:auto-download';

type Conn = { type?: string; saveData?: boolean; addEventListener?: (e: string, f: () => void) => void };
const conn = () => (navigator as Navigator & { connection?: Conn }).connection;

/** True on Wi-Fi or a cable, with Data Saver off (unknown connections count as not Wi-Fi). */
export function onWifi(): boolean {
  const c = conn();
  return navigator.onLine && !c?.saveData && (c?.type === 'wifi' || c?.type === 'ethernet');
}

export const autoDownload = () => localStorage.getItem(AUTO_KEY) !== 'off';

let running = false;
async function run() {
  if (running || !autoDownload() || !onWifi()) return;
  const last = Number(localStorage.getItem(LAST) ?? 0);
  if (Date.now() - last < 20 * 3600_000) return;
  running = true;
  try {
    const { hymnsContent } = await import('./hymns.svelte');
    if (!hymnsContent.manifest) await hymnsContent.load();
    await hymnsContent.saveAllTunes();
    const { bibleContent } = await import('./bible.svelte');
    let tr: Translation = 'KJV';
    try {
      tr = (JSON.parse(localStorage.getItem('hmmi:bible') ?? '{}').tr as Translation) || 'KJV';
    } catch {
      /* the default */
    }
    if (onWifi()) await bibleContent.saveAll(tr);
    localStorage.setItem(LAST, String(Date.now()));
  } finally {
    running = false;
  }
}

/** Starts a while after sign-in (so the app opens first), and again when Wi-Fi comes on. */
export function startBackgroundDownloads() {
  setTimeout(() => void run(), 15_000);
  conn()?.addEventListener?.('change', () => void run());
}
