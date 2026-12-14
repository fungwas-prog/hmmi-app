import { describe, expect, it } from 'vitest';
import { parsePassage, passageVerses, preachMinutes, wordCount } from '../../shared/workspace';

describe("the Elders' workspace", () => {
  it('reads scripture references with verse ranges', () => {
    expect(parsePassage('John 3:16-18')).toMatchObject({
      book: 43,
      chapter: 3,
      from: 16,
      to: 18,
      label: 'John 3:16–18',
    });
    expect(parsePassage('1 Cor 13:4–7')).toMatchObject({ book: 46, chapter: 13, from: 4, to: 7 });
    expect(parsePassage('Psalm 23')).toMatchObject({ book: 19, chapter: 23, from: null, label: 'Psalms 23' });
    expect(parsePassage('John 3:18-16')).toBeNull();
    expect(parsePassage('hello')).toBeNull();
  });

  it('takes the verses from the chapter', () => {
    const chapters = [['a', 'b', 'c', 'd']];
    const p = parsePassage('Genesis 1:2-3')!;
    expect(passageVerses(chapters, p)).toEqual([
      { n: 2, text: 'b' },
      { n: 3, text: 'c' },
    ]);
    expect(passageVerses(chapters, parsePassage('Genesis 1')!)).toHaveLength(4);
    expect(passageVerses(chapters, parsePassage('Genesis 1:3-9')!)).toHaveLength(2);
  });

  it('counts words and preaching time', () => {
    expect(wordCount('In the beginning God’s Word — was 2 things.')).toBe(8);
    expect(preachMinutes(2600)).toBe(20);
  });
});

describe('publishing writing', () => {
  it('leaves out the outline title, unfilled labels and empty lines at the end', async () => {
    const { forPublishing } = await import('../../shared/workspace');
    expect(
      forPublishing(
        '<h1>Devotional</h1><p><strong>Reading:</strong> </p><p>Come.</p><blockquote><p>x</p></blockquote><p></p><p></p>',
      ),
    ).toBe('<p>Come.</p><blockquote><p>x</p></blockquote>');
    expect(forPublishing('<p><strong>Reading:</strong> Psalm 23</p>')).toBe(
      '<p><strong>Reading:</strong> Psalm 23</p>',
    );
  });
});
