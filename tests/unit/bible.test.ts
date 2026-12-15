import { describe, expect, it } from 'vitest';
import { BOOKS, parseRef, refLabel, segments } from '../../shared/bible';

describe('references', () => {
  it('reads the usual ways of writing a passage', () => {
    expect(parseRef('John 3:16')).toEqual({ book: 43, chapter: 3, verse: 16 });
    expect(parseRef('Ps 23')).toEqual({ book: 19, chapter: 23, verse: undefined });
    expect(parseRef('1 Cor 13')).toEqual({ book: 46, chapter: 13, verse: undefined });
    expect(parseRef('song of solomon 2')).toEqual({ book: 22, chapter: 2, verse: undefined });
    expect(parseRef('Rev')).toEqual({ book: 66, chapter: 1, verse: undefined });
    expect(parseRef('Phile 1')).toEqual({ book: 57, chapter: 1, verse: undefined });
  });
  it('refuses what is not a reference', () => {
    expect(parseRef('')).toBeNull();
    expect(parseRef('hello world 3')).toBeNull();
  });
  it('labels references', () => {
    expect(refLabel({ book: 43, chapter: 3, verse: 16 })).toBe('John 3:16');
    expect(BOOKS).toHaveLength(66);
  });
});

describe('red letters and italics', () => {
  it('marks a whole verse red', () => {
    expect(segments('I am the way.', 1)).toEqual([{ text: 'I am the way.', red: true }]);
  });
  it('marks only the quoted words red', () => {
    expect(segments('Jesus saith unto him, I am the way.', ['I am the way.'])).toEqual([
      { text: 'Jesus saith unto him, ' },
      { text: 'I am the way.', red: true },
    ]);
  });
  it('shows [added words] in italics without the brackets', () => {
    expect(segments('In the beginning [was] the Word', undefined)).toEqual([
      { text: 'In the beginning ' },
      { text: 'was', italic: true },
      { text: ' the Word' },
    ]);
  });
});

describe('service readings', () => {
  it('splits the readings and opens each at its first verse', async () => {
    const { readingRefs } = await import('../../shared/bible');
    const r = readingRefs('Colossians 3:1; Isaiah 14:4-7, Psalms 23\nJohn 3:16, 18; not a book');
    expect(r.map((x) => x.label)).toEqual([
      'Colossians 3:1',
      'Isaiah 14:4-7',
      'Psalms 23',
      'John 3:16, 18',
      'not a book',
    ]);
    expect(r.map((x) => x.ref && `${x.ref.book}:${x.ref.chapter}:${x.ref.verse ?? ''}`)).toEqual([
      '51:3:1',
      '23:14:4',
      '19:23:',
      '43:3:16',
      null,
    ]);
  });
});

describe('selected verses', () => {
  it('names the verses chosen, joining runs', async () => {
    const { versesLabel } = await import('../../shared/bible');
    expect(versesLabel(43, 3, [16])).toBe('John 3:16');
    expect(versesLabel(43, 3, [5, 3, 4, 9])).toBe('John 3:3–5, 9');
  });
});

describe('reading references with ranges', () => {
  it('keeps the last verse of a range in the same chapter', async () => {
    const { readingRefs } = await import('../../shared/bible');
    expect(readingRefs('John 3:16-18; Psalm 23')).toEqual([
      { label: 'John 3:16-18', ref: { book: 43, chapter: 3, verse: 16, to: 18 } },
      { label: 'Psalm 23', ref: { book: 19, chapter: 23 } },
    ]);
    expect(readingRefs('Genesis 1:31-2:3')[0]!.ref).toEqual({ book: 1, chapter: 1, verse: 31 });
  });
});
