import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  lineAt,
  lineTimes,
  melody,
  passLineTimes,
  plan,
  shape,
  syllables,
  tappedNote,
} from '../../src/lib/music/follow';
import { once, polyphony, readTune, type Note, type Tune } from '../../src/lib/music/synth';
import { bookEntries, type Hymnal } from '../../shared/hymns';

/** A made-up tune: one melody note per syllable, a long note (a breath) at the end of each line. */
function sung(lines: number[], passes = 1, introNotes = 0): Tune {
  const notes: Note[] = [];
  let t = 0;
  const add = (pitch: number, d: number) => {
    notes.push({ time: t, duration: d * 0.9, midi: pitch, velocity: 0.7 });
    notes.push({ time: t, duration: d * 0.9, midi: pitch - 12, velocity: 0.5 });
    t += d;
  };
  for (let i = 0; i < introNotes; i++) add(60 + (i % 5), 0.5);
  for (let p = 0; p < passes; p++)
    lines.forEach((n, li) => {
      for (let k = 0; k < n; k++) add(60 + ((k * 3 + li * 2) % 12), k === n - 1 ? 1.5 : 0.5);
    });
  return { notes, length: t };
}

describe('syllables', () => {
  it('counts syllables the way a hymn is sung', () => {
    expect(syllables('Amazing grace, how sweet the sound')).toBe(8);
    expect(syllables('That saved a wretch like me')).toBe(6);
    expect(syllables('Holy, holy, holy! Lord God Almighty!')).toBe(11);
  });
});

describe('following the words', () => {
  const words = [
    'Amazing grace, how sweet the sound',
    'That saved a wretch like me',
    'I once was lost',
    'But now am found',
  ];
  const syl = words.map(syllables);

  it('finds each line where its notes start', () => {
    const tune = sung(syl);
    const times = lineTimes(tune, 0, tune.length, words);
    // Line k starts after the notes of the lines before it.
    let t = 0;
    const expected = [0];
    syl.slice(0, -1).forEach((n) => {
      t += (n - 1) * 0.5 + 1.5;
      expected.push(t);
    });
    times.forEach((x, k) => expect(x).toBeCloseTo(expected[k]!, 5));
    expect(lineAt(times, 0.1)).toBe(0);
    expect(lineAt(times, expected[2]! + 0.1)).toBe(2);
    expect(lineAt(times, tune.length)).toBe(3);
  });

  it('plays a one-pass tune once per verse, after an intro from its end', () => {
    const tune = sung(syl);
    const sh = shape(
      tune,
      3,
      syl.reduce((a, b) => a + b),
    );
    expect(sh.one).toBe(true);
    const segs = plan(sh, 3, true);
    expect(segs.map((s) => s.kind)).toEqual(['intro', 'verse', 'verse', 'verse']);
    expect(segs[1]).toMatchObject({ from: 0, to: tune.length });
  });

  it('finds the verses in a full accompaniment instead of repeating the whole file', () => {
    const tune = sung(syl, 4, 12);
    const sh = shape(
      tune,
      4,
      syl.reduce((a, b) => a + b),
    );
    expect(sh.one).toBe(false);
    expect(sh.passes).toHaveLength(4);
    expect(sh.intro).not.toBeNull();
    const segs = plan(sh, 4, true);
    // Each verse's lines start at the same place within its pass.
    const first = passLineTimes(tune, sh, segs[1]!, words).map((t) => t - segs[1]!.from);
    const last = passLineTimes(tune, sh, segs[4]!, words).map((t) => t - segs[4]!.from);
    first.forEach((t, k) => expect(last[k]).toBeCloseTo(t, 3));
  });

  it('times every line of a real hymn in order, inside the verse', () => {
    const cis = JSON.parse(readFileSync('content/hymns/cis.json', 'utf8')) as Hymnal['cis'];
    const sdah = JSON.parse(readFileSync('content/hymns/sdah.json', 'utf8')) as Hymnal['sdah'];
    const e = bookEntries({ cis, sdah }, 'z').find((x) => x.num === 1)!;
    const file = readFileSync(`content/tunes/cis/1.mid`);
    const tune = readTune(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    expect(melody(tune).length).toBeGreaterThan(10);
    const lines = [...e.verses[0]!.l, ...(e.verses[0]!.r ?? e.hymn.r ?? [])];
    const sh = shape(
      tune,
      e.verses.length,
      lines.reduce((a, l) => a + syllables(l), 0),
    );
    const seg = plan(sh, 1, false)[0]!;
    const times = passLineTimes(tune, sh, seg, lines);
    expect(times).toHaveLength(lines.length);
    expect(times[0]).toBe(seg.from);
    for (let k = 1; k < times.length; k++) {
      expect(times[k]!).toBeGreaterThan(times[k - 1]!);
      expect(times[k]!).toBeLessThan(seg.to);
    }
  });

  it("uses an Elder's tapped timing, in every verse of a full accompaniment", () => {
    const tune = sung(syl, 3);
    const sh = shape(
      tune,
      3,
      syl.reduce((a, b) => a + b),
    );
    const segs = plan(sh, 3, false);
    // Taps a little after lines 2–4 begin, as a person would.
    const auto = passLineTimes(tune, sh, segs[0]!, words);
    const idx: number[] = [];
    for (const t of auto.slice(1)) idx.push(tappedNote(tune, segs[0]!, t + 0.1, [0, ...idx]));
    const set = [0, ...idx];
    const first = passLineTimes(tune, sh, segs[0]!, words, set);
    first.forEach((t, k) => expect(t).toBeCloseTo(auto[k]!, 5));
    const third = passLineTimes(tune, sh, segs[2]!, words, set).map((t) => t - segs[2]!.from);
    third.forEach((t, k) => expect(t).toBeCloseTo(first[k]! - segs[0]!.from, 5));
    // A timing for a different number of lines is ignored.
    expect(passLineTimes(tune, sh, segs[0]!, words.slice(0, 3), set)).toHaveLength(3);
  });

  it('keeps tapped lines in order even when taps come too fast', () => {
    const tune = sung(syl);
    const seg = plan(shape(tune, 1, 0), 1, false)[0]!;
    const a = tappedNote(tune, seg, 2, []);
    expect(tappedNote(tune, seg, 2, [a])).toBe(a + 1);
    // A tap right at the start still leaves line 1 its own note.
    expect(tappedNote(tune, seg, 0, [0])).toBe(1);
  });
});

describe('reading a tune', () => {
  const read = (path: string) => {
    const file = readFileSync(path);
    return readTune(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  };
  it('plays each note once, though the SDA Hymnal files carry every voice three times', () => {
    const tune = read('content/tunes/sdah/314.mid');
    expect(polyphony(tune)).toBeLessThanOrEqual(6);
    const key = (n: Note) => `${Math.round(n.time * 200)}:${n.midi}`;
    expect(new Set(tune.notes.map(key)).size).toBe(tune.notes.length);
    // Nothing of the music is lost: copies only.
    expect(once([...tune.notes, ...tune.notes])).toHaveLength(tune.notes.length);
    expect(tune.length).toBeGreaterThan(60);
  });
  it('leaves a single-line tune as it is', () => {
    expect(read('content/tunes/cis/213.mid').notes).toHaveLength(60);
  });
});
