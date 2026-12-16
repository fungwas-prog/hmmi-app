import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROLES = new Set(['narrator', 'jesus', 'god', 'man', 'woman', 'innerMan', 'innerWoman']);
const voices: Record<string, Record<string, Record<string, [string, number][]>>> = JSON.parse(
  readFileSync('content/bible/KJV-voices.json', 'utf8'),
);
const kjv = (b: string) =>
  JSON.parse(readFileSync(`content/bible/KJV/${b.padStart(2, '0')}.json`, 'utf8')).c as string[][];
const text = (b: string, c: number, v: number) => kjv(b)[c - 1]![v - 1]!;
const read = (b: number, c: number, v: number) => {
  const spans = voices[b]![c]![v]!;
  const verse = text(String(b), c, v);
  return spans.map(([role, end], k) => `${role}: ${verse.slice(k ? spans[k - 1]![1] : 0, end).trim()}`);
};

describe('who speaks in the KJV', () => {
  it('covers each verse exactly, in order, with known voices', () => {
    for (const [b, chapters] of Object.entries(voices)) {
      const book = kjv(b);
      for (const [c, verses] of Object.entries(chapters))
        for (const [v, spans] of Object.entries(verses)) {
          const verse = book[Number(c) - 1]![Number(v) - 1]!;
          expect(spans.at(-1)![1], `${b} ${c}:${v}`).toBe(verse.length);
          spans.forEach(([role, end], k) => {
            expect(ROLES.has(role), `${b} ${c}:${v} ${role}`).toBe(true);
            expect(end).toBeGreaterThan(k ? spans[k - 1]![1] : 0);
          });
        }
    }
  });
  it('reads well-known conversations right', () => {
    expect(read(1, 3, 1)).toEqual([
      'narrator: Now the serpent was more subtil than any beast of the field which the Lord God had made. And he said unto the woman,',
      'man: Yea, hath God said,',
      'god: Ye shall not eat of every tree of the garden?',
    ]);
    expect(read(2, 3, 4)).toEqual([
      'narrator: And when the Lord saw that he turned aside to see, God called unto him out of the midst of the bush, and said,',
      'god: Moses, Moses.',
      'narrator: And he said,',
      'man: Here am I.',
    ]);
    expect(read(43, 4, 17)).toEqual([
      'narrator: The woman answered and said,',
      'woman: I have no husband.',
      'narrator: Jesus said unto her,',
      'jesus: Thou hast well said, I have no husband:',
    ]);
  });
});
