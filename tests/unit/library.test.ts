import { describe, expect, it } from 'vitest';
import { searchNotes, type SermonNote } from '../../shared/library';

const n = (o: Partial<SermonNote>): SermonNote => ({
  id: 'x',
  date: '2026-12-05',
  service: 'Sabbath Service',
  sermonTitle: null,
  preacher: null,
  readings: null,
  prayerPoints: null,
  notes: null,
  leadersOnly: false,
  ...o,
});

describe('sermon notes in the Library', () => {
  const notes = [
    n({
      id: 'a',
      date: '2026-02-14',
      sermonTitle: "Hearing God's voice",
      preacher: 'Apostle Phiri',
      readings: 'John 10:27',
    }),
    n({
      id: 'b',
      date: '2026-12-05',
      sermonTitle: 'Always be happy',
      preacher: 'Prophet Malumo',
      readings: 'Psalms 23:6',
    }),
    n({ id: 'c', date: '2026-12-19', sermonTitle: 'Next week' }),
    n({ id: 'd', date: '2026-11-28' }),
  ];
  it('lists past notes with something in them, newest first', () => {
    expect(searchNotes(notes, '', '2026-12-12').map((x) => x.id)).toEqual(['b', 'a']);
  });
  it('finds notes by preacher, reading or title words', () => {
    expect(searchNotes(notes, 'malumo', '2026-12-12').map((x) => x.id)).toEqual(['b']);
    expect(searchNotes(notes, 'john', '2026-12-12').map((x) => x.id)).toEqual(['a']);
    expect(searchNotes(notes, 'god voice', '2026-12-12').map((x) => x.id)).toEqual(['a']);
  });
});
