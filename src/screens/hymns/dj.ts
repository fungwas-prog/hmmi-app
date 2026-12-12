/** What the hymn player needs from Auto DJ (kept by the hymn list, which knows every hymn). */
import type { DjBook } from '../../../shared/dj';
import type { Entry } from '../../../shared/hymns';

export interface DjControl {
  on: boolean;
  book: DjBook;
  setOn: (on: boolean) => void;
  setBook: (b: DjBook) => void;
  /** The hymn to play after this one. */
  next: (cur: Entry) => Entry | null;
  /** Record how much of a hymn was heard (1 = to the end). */
  heard: (e: Entry, fraction: number) => void;
  /** Open the next hymn and start it. */
  advance: (e: Entry) => void;
  like: (e: Entry, v: 1 | -1) => void;
  likeOf: (e: Entry) => number;
}

export const DJ_BOOKS: Record<DjBook, string> = {
  mix: 'Both hymnals',
  cis: 'Christ in Song',
  sdah: 'SDA Hymnal',
  same: 'Same book as this hymn',
};
