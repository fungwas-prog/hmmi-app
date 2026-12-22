import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FROM_PRINT, bookEntries, search, stanzas, topicCounts, tunePath, type Hymnal } from '../../shared/hymns';

const hymnal: Hymnal = {
  cis: JSON.parse(readFileSync('content/hymns/cis.json', 'utf8')),
  sdah: JSON.parse(readFileSync('content/hymns/sdah.json', 'utf8')),
};

describe('the church hymnals', () => {
  it('has the three books with the counts Version 55 shows', () => {
    expect(bookEntries(hymnal, 'z')).toHaveLength(300);
    // 1908 runs 1–949; hymn 389 is not in the church's file (a gap to fill in the hymnal itself).
    expect(bookEntries(hymnal, '1908')).toHaveLength(948);
    expect(bookEntries(hymnal, 'sdah')).toHaveLength(695);
  });

  it('numbers the pew book by its own numbers, with its own titles', () => {
    const z = bookEntries(hymnal, 'z');
    expect(z[0]!.num).toBe(1);
    expect(z.at(-1)!.num).toBe(300);
  });

  it('carries no words for SDA hymns still under copyright, only the first line', () => {
    const limited = bookEntries(hymnal, 'sdah').filter((e) => e.hymn.cr);
    expect(limited.length).toBe(145);
    expect(limited.every((e) => e.verses.length === 0 && !!e.hymn.f)).toBe(true);
  });
});

describe('search', () => {
  const z = bookEntries(hymnal, 'z');
  it('puts the exact number first', () => {
    expect(search(z, '12').results[0]!.num).toBe(12);
  });
  it('finds by title before words, and caps the list', () => {
    const { results, total } = search(z, 'jesus');
    expect(total).toBeGreaterThan(results.length - 1);
    expect(results.length).toBeLessThanOrEqual(120);
    const firstWordsOnly = results.findIndex((e) => !e.first.includes('jesus'));
    if (firstWordsOnly >= 0) expect(results.slice(firstWordsOnly).every((e) => !e.first.includes('jesus'))).toBe(true);
  });
  it('ignores case and punctuation', () => {
    expect(search(z, 'AMAZING').total).toBe(search(z, 'amazing').total);
  });
});

describe('stanzas and topics', () => {
  const withRefrain = bookEntries(hymnal, 'z').find((e) => e.hymn.r?.length && e.verses.length >= 2)!;
  it('shows the refrain after the first verse, or after every verse when asked', () => {
    const once = stanzas(withRefrain, false).filter((s) => s.label === 'Refrain').length;
    const every = stanzas(withRefrain, true).filter((s) => s.label === 'Refrain').length;
    expect(once).toBe(1);
    expect(every).toBe(withRefrain.verses.length);
  });
  it('lists topics with counts', () => {
    const t = topicCounts(bookEntries(hymnal, 'z'));
    expect(t.length).toBeGreaterThan(5);
    expect(t.every((x) => x.count > 0)).toBe(true);
  });
});

describe('tunes', () => {
  it('uses SDA tunes only for hymns not under copyright', () => {
    const sdah = bookEntries(hymnal, 'sdah');
    const all = { cis: [], sdah: sdah.map((e) => e.num) };
    const limited = sdah.find((e) => e.hymn.cr)!;
    const free = sdah.find((e) => !e.hymn.cr)!;
    expect(tunePath(limited, all)).toBeNull();
    expect(tunePath(free, all)).toBe(`tunes/sdah/${String(free.num).padStart(3, '0')}.mid`);
  });
  it("plays the original tune, and an Elder's upload only where there is no other", () => {
    const pew = bookEntries(hymnal, 'z').find((e) => e.hymn.z && e.hymn.n < 2000)!;
    const cisOnly = { cis: [pew.hymn.z!], sdah: [] };
    expect(tunePath(pew, cisOnly)).toBe(`tunes/cis/${pew.hymn.z}.mid`);
    expect(tunePath(pew, { ...cisOnly, elder: [pew.hymn.n] })).toBe(`tunes/cis/${pew.hymn.z}.mid`);
    expect(tunePath(pew, { cis: [], sdah: [], elder: [pew.hymn.n] })).toBe(`tunes/elder/${pew.hymn.n}.mid`);
    // "Just As I Am" (26 in our book, 145 in 1908): the usual tune, not the upload.
    const just = bookEntries(hymnal, 'z').find((e) => e.num === 26)!;
    expect(just.hymn.n).toBe(145);
    expect(tunePath(just, { cis: [26], sdah: [], elder: [145] })).toBe('tunes/cis/26.mid');
    // Its own tune is Bradbury's Woodworth (SDA Hymnal 314); the Christ in Song file is another melody.
    expect(tunePath(just, { cis: [26], sdah: [313, 314], elder: [145] })).toBe('tunes/sdah/314.mid');
    // In the SDA Hymnal, 313 and 314 keep the two melodies that book prints.
    const book = bookEntries(hymnal, 'sdah');
    const both = { cis: [], sdah: [313, 314] };
    const no = (n: number) => book.find((e) => e.num === n)!;
    expect(tunePath(no(313), both)).toBe('tunes/sdah/313.mid');
    expect(tunePath(no(314), both)).toBe('tunes/sdah/314.mid');
    // "My Song" (213 in our book) has its melody, set from the printed page.
    const song = bookEntries(hymnal, 'z').find((e) => e.num === 213)!;
    expect(song.title).toBe('My Song');
    expect(tunePath(song, { cis: [213], sdah: [], elder: [] })).toBe('tunes/cis/213.mid');
    // Every tune set from print is there, and only one hymn of our book is still without music.
    const tunes = (b: string) => readdirSync(`content/tunes/${b}`).map((x) => Number(x.replace('.mid', '')));
    const have = { cis: tunes('cis'), sdah: tunes('sdah'), elder: tunes('elder') };
    for (const z of FROM_PRINT) expect(have.cis).toContain(z);
    const silent = bookEntries(hymnal, 'z').filter((e) => !tunePath(e, have));
    expect(silent.map((e) => e.num)).toEqual([186]);
    // A hymn whose SDA tune may not be used falls back to an Elder's upload for its 1908 twin.
    const sda = book.find((e) => e.hymn.m && e.hymn.cr)!;
    expect(tunePath(sda, { cis: [], sdah: [sda.num] })).toBeNull();
    expect(tunePath(sda, { cis: [], sdah: [], elder: [sda.hymn.m!] })).toBe(`tunes/elder/${sda.hymn.m}.mid`);
  });
});

describe('SDA Hymnal topics', () => {
  it('gives an SDA hymn the topics of its Christ in Song twin', async () => {
    const { readFileSync } = await import('node:fs');
    const { bookEntries, topicCounts } = await import('../../shared/hymns');
    const hymnal = {
      cis: JSON.parse(readFileSync('content/hymns/cis.json', 'utf8')),
      sdah: JSON.parse(readFileSync('content/hymns/sdah.json', 'utf8')),
    };
    const sdah = bookEntries(hymnal, 'sdah');
    const withTopics = sdah.filter((e) => e.topics.length);
    expect(withTopics.length).toBeGreaterThan(200);
    const twin = sdah.find((e) => e.hymn.m)!;
    const cis = bookEntries(hymnal, '1908').find((e) => e.num === twin.hymn.m)!;
    expect(twin.topics).toEqual(cis.topics);
    expect(topicCounts(sdah).length).toBeGreaterThan(10);
  });
});
