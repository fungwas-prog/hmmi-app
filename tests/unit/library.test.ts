import { describe, expect, it } from 'vitest';
import {
  addMonth,
  isVideoLink,
  monthDays,
  planFromLines,
  searchNotes,
  videoEmbed,
  type SermonNote,
} from '../../shared/library';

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

describe('videos and devotions', () => {
  it('plays YouTube links in the app and opens other links', () => {
    expect(videoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(videoEmbed('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(videoEmbed('https://m.youtube.com/live/dQw4w9WgXcQ')).toContain('/embed/dQw4w9WgXcQ');
    expect(videoEmbed('https://www.facebook.com/hmmi/videos/123')).toBeNull();
    expect(isVideoLink('https://www.facebook.com/hmmi/videos/123')).toBe(true);
    expect(isVideoLink('https://drive.google.com/file/d/abc/view')).toBe(true);
    expect(isVideoLink('http://youtube.com/watch?v=x')).toBe(false);
    expect(isVideoLink('https://evil.example.com/youtube.com')).toBe(false);
  });

  it('turns a month of readings, one line per day, into days', () => {
    expect(monthDays('2027-02')).toHaveLength(28);
    expect(monthDays('2028-02')).toHaveLength(29);
    expect(planFromLines('2026-12', 'Psalm 1\n\nProverbs 1-2\n')).toEqual([
      { date: '2026-12-01', scripture: 'Psalm 1' },
      { date: '2026-12-03', scripture: 'Proverbs 1-2' },
    ]);
    expect(addMonth('2026-12', 1)).toBe('2027-01');
    expect(addMonth('2027-01', -1)).toBe('2026-12');
  });
});
