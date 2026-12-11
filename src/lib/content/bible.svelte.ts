/**
 * The Bible on the phone. A book is read from the phone's copy when saved,
 * else downloaded and kept. "Save for offline" fetches the rest; a changed
 * translation (new fingerprint in the manifest) is fetched again.
 */
import { bookFile, type BibleBook, type Translation } from '../../../shared/bible';
import { hymnsContent } from './hymns.svelte';
import { contentStore } from './store';

class BibleContent {
  saving = $state<{ tr: Translation; done: number; total: number } | null>(null);
  saved = $state<Partial<Record<Translation, number>>>({});
  private stopSaving = false;

  /** The manifest (shared with hymns); loads it if needed. */
  async info(tr: Translation) {
    await hymnsContent.load();
    return hymnsContent.manifest?.bible?.[tr] ?? null;
  }

  private key = (tr: Translation, book: number) => `bible:${tr}:${bookFile(book)}`;

  async book(tr: Translation, book: number): Promise<BibleBook | null> {
    const info = await this.info(tr);
    const have = await contentStore.get(this.key(tr, book));
    if (have && typeof have.data === 'string' && (!info || have.version === info.version)) return JSON.parse(have.data);
    try {
      const res = await fetch(`/content/bible/${tr}/${bookFile(book)}.json?v=${info?.version ?? ''}`);
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      await contentStore.put(this.key(tr, book), text, info?.version ?? '');
      return JSON.parse(text);
    } catch {
      // Offline: an older saved copy is better than nothing.
      return have && typeof have.data === 'string' ? JSON.parse(have.data) : null;
    }
  }

  async countSaved(tr: Translation) {
    const info = await this.info(tr);
    if (!info) return 0;
    const have = await contentStore.which(info.books.map((b) => this.key(tr, b.book)));
    this.saved = { ...this.saved, [tr]: have.size };
    return have.size;
  }

  /** Saves the whole translation on the phone. Returns how many books failed, or -1 if offline. */
  async saveAll(tr: Translation): Promise<number> {
    if (this.saving) return 0;
    const info = await this.info(tr);
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!info || !navigator.onLine || conn?.saveData) return -1;
    const todo = [...info.books.map((b) => b.book)];
    this.saving = { tr, done: 0, total: todo.length };
    this.stopSaving = false;
    let failed = 0;
    const worker = async () => {
      while (todo.length && !this.stopSaving) {
        const b = todo.shift()!;
        if (!(await this.book(tr, b))) failed++;
        if (this.saving) this.saving = { ...this.saving, done: this.saving.done + 1 };
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    this.saving = null;
    await this.countSaved(tr);
    return failed;
  }

  stop() {
    this.stopSaving = true;
  }
}

export const bibleContent = new BibleContent();
