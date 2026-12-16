import { describe, expect, it } from 'vitest';
import { castChapter } from '../../shared/cast';

const roles = (v: { text: string; role: string }[]) => v.map((s) => `${s.role}: ${s.text.trim()}`);

describe('who speaks in a chapter (BSB)', () => {
  it('Genesis 3: narrator, the serpent, the woman, and God quoted inside their words', () => {
    const v = castChapter([
      'Now the serpent was more crafty than any beast of the field that the LORD God had made. And he said to the woman, “Did God really say, ‘You must not eat from any tree in the garden?’”',
      'The woman answered the serpent, “We may eat the fruit of the trees of the garden,',
      'but about the fruit of the tree in the middle of the garden, God has said, ‘You must not eat of it or touch it, or you will die.’”',
      '“You will not surely die,” the serpent told her.',
    ]);
    expect(roles(v[0]!)).toEqual([
      'narrator: Now the serpent was more crafty than any beast of the field that the LORD God had made. And he said to the woman,',
      'man: “Did God really say,',
      'god: ‘You must not eat from any tree in the garden?’',
      'man: ”',
    ]);
    expect(v[1]!.map((s) => s.role)).toEqual(['narrator', 'woman']);
    expect(v[2]!.map((s) => s.role)).toEqual(['woman', 'god', 'woman']);
    // The serpent again: told after the quotation.
    expect(v[3]!.map((s) => s.role)).toEqual(['man', 'narrator']);
  });

  it('Matthew 25: Jesus’ parable goes on over verses; its people speak inside it', () => {
    const v = castChapter(
      [
        '“At that time the kingdom of heaven will be like ten virgins who took their lamps and went out to meet the bridegroom.',
        'Five of them were foolish, and five were wise.',
        'The foolish ones said to the wise, ‘Give us some of your oil; our lamps are going out.’',
        '‘No,’ said the wise ones, ‘or there may not be enough for both us and you.’',
        'But he replied, ‘Truly I tell you, I do not know you.’',
        'Therefore keep watch, because you do not know the day or the hour.',
      ],
      new Set([1, 2, 3, 4, 5, 6]),
    );
    expect(v.map((x) => x[0]!.role)).toEqual(['jesus', 'jesus', 'jesus', 'innerWoman', 'jesus', 'jesus']);
    expect(v[2]!.map((s) => s.role)).toEqual(['jesus', 'innerWoman']);
    expect(v[4]!.map((s) => s.role)).toEqual(['jesus', 'innerMan']);
  });

  it('keeps apostrophes and plain narration as they are', () => {
    const v = castChapter(['It’s the Lord’s servants’ day.', 'Mary said, “It’s good.”']);
    expect(roles(v[0]!)).toEqual(['narrator: It’s the Lord’s servants’ day.']);
    expect(v[1]!.map((s) => s.role)).toEqual(['narrator', 'woman']);
  });
});

describe('real chapters (BSB text, KJV red letters)', async () => {
  const { readFileSync } = await import('node:fs');
  const red = JSON.parse(readFileSync('content/bible/KJV-words-of-christ.json', 'utf8'));
  const chapter = (book: number, ch: number) => {
    const b = JSON.parse(readFileSync(`content/bible/BSB/${String(book).padStart(2, '0')}.json`, 'utf8'));
    const christ = new Set(Object.keys(red[String(book - 1)]?.[String(ch)] ?? {}).map(Number));
    return castChapter(b.c[ch - 1], christ).map((v) => v.filter((s) => s.role !== 'narrator').map((s) => s.role));
  };
  it('John 4: Jesus and the Samaritan woman', () => {
    const v = chapter(43, 4);
    expect(v[6]).toEqual(['jesus']); // Give Me a drink.
    expect(v[8]).toEqual(['woman', 'woman']); // “You are a Jew,” said the woman. “How can You…”
    expect(v[16]).toEqual(['woman', 'jesus']); // “I have no husband,” the woman replied. Jesus said…
  });
  it('Ruth 1: Naomi, and Orpah and Ruth together', () => {
    const v = chapter(8, 1);
    expect(v[7]).toEqual(['woman']);
    expect(v[9]).toEqual(['woman']); // and said, “Surely we will return…”
    expect(v[15]).toEqual(['woman']); // But Ruth replied
  });
  it('Luke 1: the angel and Mary', () => {
    const v = chapter(42, 1);
    expect(v[27]).toEqual(['man']); // The angel appeared to her and said
    expect(v[37]).toEqual(['woman', 'woman']); // “I am the Lord’s servant,” Mary answered. “May it…”
  });
});

describe('God speaking', () => {
  it('the LORD and God have their own voice', () => {
    const v = castChapter([
      'Then the LORD said to Moses, “Go to Pharaoh.”',
      'Moses said to the LORD, “Who am I?”',
      'And God said, “Let there be light.”',
    ]);
    expect(v.map((x) => x.filter((s) => s.role !== 'narrator').map((s) => s.role))).toEqual([
      ['god'],
      ['man'],
      ['god'],
    ]);
  });
});
