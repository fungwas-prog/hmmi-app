/**
 * Hymn reading preferences. Size, refrain and recent hymns stay on the phone;
 * favourites are kept on the account (userPrefs/{uid}) so they follow the
 * person to another phone, as in Version 55.
 */
import { doc, onSnapshot, type Firestore, type Unsubscribe } from 'firebase/firestore';
import type { SyncEngine } from '../sync/engine';
import type { Book } from '../../../shared/hymns';
import { EMPTY_PREFS, type DjPrefs } from '../../../shared/dj';

const KEY = 'hmmi:hymns';

interface Local {
  size: number;
  repeat: boolean;
  recent: string[];
  book: Book;
}

export class HymnPrefs {
  size = $state(19);
  repeat = $state(false);
  recent = $state<string[]>([]);
  book = $state<Book>('z');
  favourites = $state<string[]>([]);
  /** Auto DJ's 👍/👎 and listening history, kept with the account. */
  dj = $state<DjPrefs>(EMPTY_PREFS);
  private djTimer: ReturnType<typeof setTimeout> | null = null;
  private stop: Unsubscribe | null = null;

  constructor(
    private readonly db: Firestore,
    private readonly sync: SyncEngine,
    private readonly uid: string,
  ) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Local>;
      if (typeof saved.size === 'number') this.size = saved.size;
      if (typeof saved.repeat === 'boolean') this.repeat = saved.repeat;
      if (Array.isArray(saved.recent)) this.recent = saved.recent.slice(0, 8);
      if (saved.book === 'z' || saved.book === '1908' || saved.book === 'sdah') this.book = saved.book;
    } catch {
      // Start with defaults.
    }
    this.stop = onSnapshot(
      doc(db, 'userPrefs', uid),
      (snap) => {
        const f = snap.get('favourites');
        if (Array.isArray(f)) this.favourites = f;
        const like = snap.get('like');
        const heard = snap.get('heard');
        if (!this.djTimer && (like || heard)) this.dj = { like: like ?? {}, heard: heard ?? {} };
      },
      () => {},
    );
  }

  private saveLocal() {
    const local: Local = { size: this.size, repeat: this.repeat, recent: this.recent, book: this.book };
    localStorage.setItem(KEY, JSON.stringify(local));
  }

  setSize(n: number) {
    this.size = Math.min(34, Math.max(14, n));
    this.saveLocal();
  }
  setRepeat(on: boolean) {
    this.repeat = on;
    this.saveLocal();
  }
  setBook(b: Book) {
    this.book = b;
    this.saveLocal();
  }
  opened(key: string) {
    this.recent = [key, ...this.recent.filter((k) => k !== key)].slice(0, 8);
    this.saveLocal();
  }

  isFavourite = (key: string) => this.favourites.includes(key);

  async toggleFavourite(key: string): Promise<boolean> {
    const on = !this.isFavourite(key);
    this.favourites = on ? [...this.favourites, key] : this.favourites.filter((k) => k !== key);
    await this.sync.submit({
      path: `userPrefs/${this.uid}`,
      data: { favourites: this.favourites },
      merge: true,
      stamp: ['updatedAt'],
      label: on ? 'Add a favourite hymn' : 'Remove a favourite hymn',
    });
    return on;
  }

  /** Updates Auto DJ's record; saved to the account a moment later (one write for a few changes). */
  saveDj(p: DjPrefs) {
    this.dj = p;
    if (this.djTimer) clearTimeout(this.djTimer);
    this.djTimer = setTimeout(() => {
      this.djTimer = null;
      void this.sync.submit({
        path: `userPrefs/${this.uid}`,
        data: { like: this.dj.like, heard: this.dj.heard },
        merge: true,
        stamp: ['updatedAt'],
        label: 'Auto DJ preferences',
      });
    }, 2500);
  }

  close() {
    this.stop?.();
  }
}
