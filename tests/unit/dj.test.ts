import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bookEntries, type Hymnal } from '../../shared/hymns';
import { EMPTY_PREFS, heard, like, pick } from '../../shared/dj';

const hymnal: Hymnal = {
  cis: JSON.parse(readFileSync('content/hymns/cis.json', 'utf8')),
  sdah: JSON.parse(readFileSync('content/hymns/sdah.json', 'utf8')),
};
const pew = bookEntries(hymnal, 'z');
const sdah = bookEntries(hymnal, 'sdah').filter((e) => e.verses.length);
const all = [...pew, ...sdah];
const seq = (xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length]!;
};

describe('Auto DJ', () => {
  it('never repeats the current hymn, its twin in the other book, or one just heard', () => {
    const cur = sdah.find((e) => e.hymn.m)!;
    for (let i = 0; i < 50; i++) {
      const n = pick(all, cur, EMPTY_PREFS, new Set(), 'mix', [], Date.now())!;
      expect(n.hymn.n).not.toBe(cur.hymn.n);
      expect(n.hymn.n).not.toBe(cur.hymn.m);
    }
    const p = heard(EMPTY_PREFS, pew[0]!.hymn.n, 1, Date.now());
    const only = pick([pew[0]!, pew[1]!], null, p, new Set(), 'mix', [], Date.now(), seq([0.5]));
    expect(only!.hymn.n).toBe(pew[1]!.hymn.n);
  });

  it('keeps to the chosen book, and leaves out 👎', () => {
    for (let i = 0; i < 20; i++)
      expect(pick(all, null, EMPTY_PREFS, new Set(), 'sdah', [], Date.now())!.book).toBe('sdah');
    const p = like(EMPTY_PREFS, pew[1]!.hymn.n, -1);
    expect(pick([pew[1]!, pew[2]!], null, p, new Set(), 'cis', [], Date.now())!.hymn.n).toBe(pew[2]!.hymn.n);
    expect(like(p, pew[1]!.hymn.n, -1).like).toEqual({});
  });

  it('leans towards favourites and liked topics', () => {
    const fav = pew[100]!;
    const wins = Array.from({ length: 60 }, () =>
      pick(pew, null, EMPTY_PREFS, new Set([fav.hymn.n]), 'cis', [], Date.now()),
    ).filter((e) => e!.hymn.n === fav.hymn.n).length;
    // Among 300 hymns, a favourite comes up far more often than 1 in 300.
    expect(wins).toBeGreaterThan(5);
  });

  it('counts a hymn played to the end for it, and one stopped early against it', () => {
    const n = pew[3]!.hymn.n;
    let p = heard(EMPTY_PREFS, n, 0.9, 60_000);
    p = heard(p, n, 0.1, 120_000);
    expect(p.heard[n]).toEqual([1, 1, 2]);
  });
});
