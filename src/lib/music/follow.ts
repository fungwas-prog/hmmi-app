/**
 * Following the words while a hymn plays, as Version 55 does:
 *  - the shape of a tune file: one pass of the tune (repeated per verse), or a full
 *    accompaniment (intro + every verse) whose passes are found by the notes repeating;
 *  - where each sung line starts inside a pass: about one melody note per syllable,
 *    lines starting after a held note or a breath, line lengths in proportion.
 * Pure functions, so they can be tested without audio.
 */
import type { Tune } from './synth';

export interface Shape {
  /** True if the file is one pass of the tune, played once per verse. */
  one: boolean;
  /** Tune time [from, to] to play as the intro, if any. */
  intro: [number, number] | null;
  /** Tune time [from, to] of each pass (verse). */
  passes: [number, number][];
}

/** A part of the performance: the intro or a verse, in tune time. */
export interface Segment {
  kind: 'intro' | 'verse';
  /** 0-based verse number (verse segments). */
  v: number;
  from: number;
  to: number;
}

/** Where the singing is: a stanza on the hymn page and a line in it. */
export interface Follow {
  stanza: number;
  line: number;
}

/** Syllables in a line of words (an estimate good enough for timing). */
export function syllables(line: string): number {
  return line
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/y(?=[aeiou])/g, 'j')
    .split(/[^a-z]+/)
    .filter(Boolean)
    .reduce((n, w) => {
      let k = (w.match(/[aeiouy]+/g) ?? []).length;
      if (k > 1 && /[^aeiou]e$/.test(w) && !/[^aeiou]le$/.test(w)) k--;
      if (k > 1 && /[^aeiou]ed$/.test(w) && !/[td]ed$/.test(w)) k--;
      return n + Math.max(1, k);
    }, 0);
}

const melodyCache = new WeakMap<Tune, number[]>();

/** Start times of the melody notes: the top voice, skipping notes sounded under a held higher note. */
export function melody(tune: Tune): number[] {
  const cached = melodyCache.get(tune);
  if (cached) return cached;
  const N = tune.notes;
  const mel: number[] = [];
  let i = 0;
  while (i < N.length) {
    const t = N[i]!.time;
    let top = -1;
    let j = i;
    while (j < N.length && N[j]!.time - t < 0.03) {
      if (N[j]!.midi > top) top = N[j]!.midi;
      j++;
    }
    let held = false;
    for (let k = Math.max(0, i - 40); k < i; k++) {
      const n = N[k]!;
      if (n.time + n.duration > t + 0.06 && n.midi > top) {
        held = true;
        break;
      }
    }
    if (!held) mel.push(t);
    i = j;
  }
  melodyCache.set(tune, mel);
  return mel;
}

/** Where the intro starts: the note nearest 75% of the way through (Version 55). */
export function introStart(tune: Tune): number {
  const target = tune.length * 0.75;
  let best = 0;
  for (const n of tune.notes) if (Math.abs(n.time - target) < Math.abs(best - target)) best = n.time;
  return best;
}

/**
 * The shape of a tune file, given how many numbered verses the hymn has and the
 * syllables in one verse with its refrain.
 */
export function shape(tune: Tune, verses: number, syl: number): Shape {
  // Onsets: notes starting together form one chord.
  const O: { t: number; p: number[]; top: number }[] = [];
  for (const n of tune.notes) {
    const g = O[O.length - 1];
    if (g && n.time - g.t < 0.03) {
      g.p.push(n.midi);
      if (n.midi > g.top) g.top = n.midi;
    } else O.push({ t: n.time, p: [n.midi], top: n.midi });
  }
  const N = O.length;
  const chords = O.map((o) => [...o.p].sort((a, b) => a - b).join(','));
  const tops = O.map((o) => o.top);
  const find = <T>(q: T[], thr: number, thr2: number): number[] | null => {
    const sim = (a: number, b: number, L: number) => {
      let k = 0;
      for (let i = 0; i < L; i++) if (q[a + i] === q[b + i]) k++;
      return k / L;
    };
    for (let L = Math.max(6, Math.floor(N / 14)); 2 * L <= N; L++)
      if (sim(N - 2 * L, N - L, L) >= thr) {
        const st = [N - L];
        while (st[st.length - 1]! - L >= 0 && sim(st[st.length - 1]! - L, N - L, L) >= thr2)
          st.push(st[st.length - 1]! - L);
        return st.reverse();
      }
    return null;
  };
  let st = N > 24 ? (find(chords, 0.8, 0.7) ?? find(tops, 0.6, 0.5)) : null;
  // A short file whose halves repeat is still one pass of the tune (verse and refrain sharing music).
  if (st && tune.length < 75 && st.length < Math.max(2, verses - 1)) st = null;
  // Check against the words: one pass has about one melody note per syllable of a verse and refrain.
  if (st && syl > 4) {
    const mel = melody(tune);
    const per = mel.filter((t) => t >= O[st![0]!]!.t).length / st.length;
    const fits = (x: number) => x >= syl * 0.7 && x <= syl * 1.6;
    if (!fits(per) && fits(mel.length)) st = null;
  }
  if (st) {
    const ts = [...st.map((i) => O[i]!.t), tune.length];
    let P = st.map((_, i) => [ts[i]!, ts[i + 1]!] as [number, number]);
    const ds = P.map((p) => p[1] - p[0]).sort((a, b) => a - b);
    const d = ds[Math.floor(ds.length / 2)]!;
    let a = ts[0]!;
    // Earlier verses played a little differently.
    while (a >= d * 0.9 + 3) {
      P.unshift([a - d, a]);
      a -= d;
    }
    if (verses > 0 && P.length > verses && P.length % verses === 0) {
      const g = P.length / verses;
      P = Array.from({ length: verses }, (_, i) => [P[i * g]![0], P[i * g + g - 1]![1]] as [number, number]);
    }
    let intro: [number, number] | null = null;
    if (a > 1.5) intro = [0, a];
    else if (P[0]) P[0][0] = 0;
    return { one: false, intro, passes: P };
  }
  if (tune.length > 75 && verses > 1) {
    const d = tune.length / verses;
    return { one: false, intro: null, passes: Array.from({ length: verses }, (_, i) => [i * d, (i + 1) * d]) };
  }
  return { one: true, intro: [introStart(tune), tune.length], passes: [[0, tune.length]] };
}

/** The performance: [intro], then one pass per verse sung. */
export function plan(sh: Shape, verses: number, intro: boolean): Segment[] {
  const out: Segment[] = [];
  if (intro && sh.intro) out.push({ kind: 'intro', v: -1, from: sh.intro[0], to: sh.intro[1] });
  const P = sh.passes;
  for (let v = 0; v < verses; v++) {
    const p = P[v < P.length ? v : Math.max(0, P.length - 2)]!;
    out.push({ kind: 'verse', v, from: p[0], to: p[1] });
  }
  return out;
}

const notesIn = (tune: Tune, from: number, to: number) => melody(tune).filter((t) => t >= from - 0.02 && t < to - 0.05);

/**
 * Best fit of the lines to the melody over the whole pass: each line gets about as
 * many notes as it has syllables, lines start after a held note or a breath, and
 * line lengths stay in proportion.
 */
function align(tune: Tune, from: number, to: number, lines: string[]): number[] | null {
  const M = notesIn(tune, from, to);
  const L = lines.length;
  const N = M.length;
  if (L < 2 || N < L + 1) return null;
  const syl = lines.map(syllables);
  const S = syl.reduce((a, b) => a + b, 0) || 1;
  const sc = N / S;
  const aa = 5 / (1 + 8 * Math.abs(sc - 1));
  const ioi = M.map((t, i) => (i ? t - M[i - 1]! : 0));
  const med = ioi.slice(1).sort((a, b) => a - b)[Math.floor((N - 1) / 2)] || 0.4;
  const br = (i: number) => Math.max(-1, Math.min(2, Math.log2(Math.max(0.05, ioi[i]!) / med)));
  const D = to - from;
  const cost = (k: number, i: number, j: number) => {
    const n = j - i;
    const ex = syl[k]! * sc;
    const dv = (n - ex) / Math.max(2, Math.sqrt(ex));
    const dl = Math.log(Math.max(0.2, (j < N ? M[j]! : to) - M[i]!) / ((D * syl[k]!) / S));
    return -aa * dv * dv - 0.6 * dl * dl;
  };
  const NEG = -1e9;
  const dp: Float64Array[] = [];
  const bk: Int32Array[] = [];
  for (let k = 0; k < L; k++) {
    dp.push(new Float64Array(N).fill(NEG));
    bk.push(new Int32Array(N).fill(-1));
  }
  dp[0]![0] = 0;
  for (let k = 1; k < L; k++)
    for (let j = k; j < N; j++) {
      let b = NEG;
      let bi = -1;
      for (let i = k - 1; i < j; i++) {
        if (dp[k - 1]![i]! <= NEG) continue;
        const v = dp[k - 1]![i]! + cost(k - 1, i, j) + br(j);
        if (v > b) {
          b = v;
          bi = i;
        }
      }
      dp[k]![j] = b;
      bk[k]![j] = bi;
    }
  let b = NEG;
  let bj = -1;
  for (let j = L - 1; j < N; j++) {
    if (dp[L - 1]![j]! <= NEG) continue;
    const v = dp[L - 1]![j]! + cost(L - 1, j, N);
    if (v > b) {
      b = v;
      bj = j;
    }
  }
  if (bj < 0) return null;
  const idx = [bj];
  for (let k = L - 1; k > 0; k--) idx.unshift(bk[k]![idx[0]!]!);
  return idx.map((i, k) => (k ? M[i]! : from));
}

/** Where each line starts within one pass [from, to], in tune time. */
export function lineTimes(tune: Tune, from: number, to: number, lines: string[]): number[] {
  if (!lines.length) return [];
  const o = align(tune, from, to, lines) ?? lines.map((_, k) => from + (k * (to - from)) / lines.length);
  // Keep lines in order and at least a moment apart.
  for (let k = 1; k < o.length; k++)
    if (!(o[k]! > o[k - 1]! + 0.3) || o[k]! >= to) {
      const left = o.length - k + 1;
      o[k] = o[k - 1]! + (to - o[k - 1]!) / (left + 0.5);
    }
  return o;
}

/**
 * Line starts for a pass. Every verse is the same tune, so in a full accompaniment the
 * lines are found once on the first pass and the same melody notes used in the others
 * (the last verse slows down at the end, which would otherwise throw the timing off).
 */
export function passLineTimes(tune: Tune, sh: Shape, seg: Segment, lines: string[], set?: number[] | null): number[] {
  // An Elder's tapped timing: the melody note (within a pass) each line starts on.
  if (set && set.length === lines.length) {
    const Mc = notesIn(tune, seg.from, seg.to);
    if (set[set.length - 1]! < Mc.length) return set.map((i, k) => (k ? Mc[i]! : seg.from));
  }
  const R = !sh.one && sh.passes.length > 1 ? sh.passes[0]! : null;
  if (!R || (R[0] === seg.from && R[1] === seg.to)) return lineTimes(tune, seg.from, seg.to, lines);
  const Mr = notesIn(tune, R[0], R[1]);
  const Mc = notesIn(tune, seg.from, seg.to);
  if (Mr.length !== Mc.length) return lineTimes(tune, seg.from, seg.to, lines);
  return lineTimes(tune, R[0], R[1], lines).map((t, k) => {
    if (!k) return seg.from;
    const i = Mr.indexOf(t);
    return i >= 0 ? Mc[i]! : seg.from + (t - R[0]);
  });
}

/**
 * ✋ Set timing: the melody note (index within the pass) nearest a tap at tune time t,
 * always after the notes chosen for the lines before (pass [0, ...] for line 1's).
 */
export function tappedNote(tune: Tune, seg: Segment, t: number, before: number[]): number {
  const M = notesIn(tune, seg.from, seg.to);
  let bi = 0;
  M.forEach((x, i) => {
    if (Math.abs(x - t) < Math.abs(M[bi]! - t)) bi = i;
  });
  const last = before[before.length - 1];
  if (last !== undefined && bi <= last) bi = last + 1;
  return Math.min(bi, Math.max(0, M.length - 1));
}

/** The line sung at tune time t within a pass, given its line start times. */
export function lineAt(times: number[], t: number): number {
  let li = 0;
  while (li + 1 < times.length && t >= times[li + 1]! - 0.05) li++;
  return li;
}
