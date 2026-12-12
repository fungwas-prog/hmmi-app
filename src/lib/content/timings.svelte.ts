/**
 * Elders' hand-set line timing (✋ Set timing), shared with everyone: for a hymn
 * (by its internal number) and tune, the melody note each line of a verse starts on.
 * Read from the phone's cache when offline, like the rest of the church's data.
 */
import { collection, onSnapshot, type Firestore, type Unsubscribe } from 'firebase/firestore';
import type { SyncEngine } from '../sync/engine';

export interface Timing {
  tune: string;
  idx: number[];
}

export class HymnTimings {
  byHymn = $state<Record<number, Timing>>({});
  private stop: Unsubscribe | null;

  constructor(
    db: Firestore,
    private readonly sync: SyncEngine,
  ) {
    this.stop = onSnapshot(
      collection(db, 'hymnTiming'),
      (snap) => {
        const out: Record<number, Timing> = {};
        snap.forEach((d) => {
          const idx = d.get('idx');
          const tune = d.get('tune');
          if (Array.isArray(idx) && idx.length && typeof tune === 'string') out[Number(d.id)] = { tune, idx };
        });
        this.byHymn = out;
      },
      () => {},
    );
  }

  /** The saved timing for this hymn, if it was set for the tune now playing. */
  for(hymn: number, tune: string): number[] | null {
    const t = this.byHymn[hymn];
    return t && t.tune === tune ? t.idx : null;
  }

  async save(hymn: number, tune: string, idx: number[], title: string) {
    this.byHymn = { ...this.byHymn, [hymn]: { tune, idx } };
    await this.sync.submit({
      path: `hymnTiming/${hymn}`,
      data: { tune, idx },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Line timing for ${title}`,
    });
  }

  /** Back to automatic timing. */
  async clear(hymn: number, tune: string, title: string) {
    const { [hymn]: _gone, ...rest } = this.byHymn;
    this.byHymn = rest;
    await this.sync.submit({
      path: `hymnTiming/${hymn}`,
      data: { tune, idx: [] },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Automatic timing for ${title}`,
    });
  }

  close() {
    this.stop?.();
    this.stop = null;
  }
}
