/**
 * The hymnal on the phone. Opens from the phone's copy at once, then checks
 * the server for a newer one; the hymnal is downloaded again only when it
 * changed. Tunes are fetched when played (and kept), or all at once on Wi-Fi.
 */
import type { Hymnal } from '../../../shared/hymns';
import { contentStore } from './store';

export interface BibleInfo {
  version: string;
  bytes: number;
  books: { book: number; name: string; chapters: number }[];
}

export interface Manifest {
  bible?: Partial<Record<'KJV' | 'BSB', BibleInfo>>;
  hymns: { file: string; bytes: number; version: string; cis: number; sdah: number };
  tunes: { cis: number[]; sdah: number[]; elder?: number[]; bytes: number };
}

const BASE = '/content/';

class HymnsContent {
  hymnal = $state<Hymnal | null>(null);
  manifest = $state<Manifest | null>(null);
  status = $state<'loading' | 'ready' | 'not-on-phone' | 'error'>('loading');
  /** Tunes on the phone, and the tune download in progress. */
  tunesSaved = $state(0);
  saving = $state<{ done: number; total: number } | null>(null);
  private started = false;
  private stopSaving = false;

  async load() {
    if (this.started) return;
    this.started = true;
    const [stored, storedManifest] = await Promise.all([contentStore.get('hymnal'), contentStore.get('manifest')]);
    if (stored && typeof stored.data === 'string') {
      this.hymnal = JSON.parse(stored.data);
      this.status = 'ready';
    }
    if (storedManifest && typeof storedManifest.data === 'string') this.manifest = JSON.parse(storedManifest.data);
    void this.countTunes();
    try {
      const res = await fetch(`${BASE}manifest.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`manifest ${res.status}`);
      const text = await res.text();
      const manifest: Manifest = JSON.parse(text);
      this.manifest = manifest;
      await contentStore.put('manifest', text, manifest.hymns.version);
      if (stored?.version !== manifest.hymns.version) {
        const h = await fetch(`${BASE}${manifest.hymns.file}`);
        if (!h.ok) throw new Error(`hymnal ${h.status}`);
        const body = await h.text();
        await contentStore.put('hymnal', body, manifest.hymns.version);
        this.hymnal = JSON.parse(body);
      }
      this.status = 'ready';
    } catch {
      if (!this.hymnal) this.status = navigator.onLine ? 'error' : 'not-on-phone';
    }
  }

  private async countTunes() {
    this.tunesSaved = (await contentStore.usage('tune:')).count;
  }

  /** A tune's bytes: from the phone, else downloaded and kept. Null if unavailable offline. */
  async tune(path: string): Promise<ArrayBuffer | null> {
    const key = `tune:${path}`;
    const have = await contentStore.get(key);
    if (have && have.data instanceof ArrayBuffer) return have.data;
    try {
      const res = await fetch(BASE + path);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      await contentStore.put(key, buf, '1');
      this.tunesSaved++;
      return buf;
    } catch {
      return null;
    }
  }

  /** All tune paths, favourites first. */
  allTunePaths(first: string[] = []): string[] {
    const m = this.manifest;
    if (!m) return [];
    const all = [
      ...m.tunes.cis.map((n) => `tunes/cis/${n}.mid`),
      ...m.tunes.sdah.map((n) => `tunes/sdah/${String(n).padStart(3, '0')}.mid`),
      ...(m.tunes.elder ?? []).map((n) => `tunes/elder/${n}.mid`),
    ];
    const pri = first.filter((p) => all.includes(p));
    return [...new Set([...pri, ...all])];
  }

  /**
   * Saves every tune on the phone, favourites first, a few at a time.
   * Respects Data Saver. Returns how many could not be downloaded.
   */
  async saveAllTunes(first: string[] = []): Promise<number> {
    if (this.saving) return 0;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!navigator.onLine || conn?.saveData) return -1;
    const paths = this.allTunePaths(first);
    const have = await contentStore.which(paths.map((p) => `tune:${p}`));
    const todo = paths.filter((p) => !have.has(`tune:${p}`));
    this.saving = { done: 0, total: todo.length };
    this.stopSaving = false;
    let failed = 0;
    const next = async (): Promise<void> => {
      while (todo.length && !this.stopSaving) {
        const p = todo.shift()!;
        if (!(await this.tune(p))) failed++;
        if (this.saving) this.saving = { ...this.saving, done: this.saving.done + 1 };
      }
    };
    await Promise.all([next(), next(), next(), next()]);
    this.saving = null;
    await this.countTunes();
    return failed;
  }

  stop() {
    this.stopSaving = true;
  }
}

export const hymnsContent = new HymnsContent();
