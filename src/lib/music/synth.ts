/**
 * A small hymn player: reads a MIDI tune and plays it through Web Audio with
 * an organ or piano voice, part by part (see follow.ts for the parts).
 */
import { Midi } from '@tonejs/midi';
import type { Segment } from './follow';

export interface Note {
  time: number;
  duration: number;
  midi: number;
  velocity: number;
}

export interface Tune {
  notes: Note[];
  /** Length of one verse, in seconds at normal speed. */
  length: number;
}

export type Voice = 'organ' | 'piano';

export interface PlayOptions {
  voice: Voice;
  /** 50–160 (%). */
  speed: number;
  /** −6..+6 semitones. */
  transpose: number;
  verses: number;
  intro: boolean;
}

export function readTune(buf: ArrayBuffer): Tune {
  const midi = new Midi(buf);
  const notes = midi.tracks
    .flatMap((t) => t.notes)
    .map((n) => ({ time: n.time, duration: n.duration, midi: n.midi, velocity: n.velocity }))
    .sort((a, b) => a.time - b.time);
  const length = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0);
  return { notes, length };
}

const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stops: ReturnType<typeof setTimeout>[] = [];

  private start = 0;
  private rate = 1;
  private timeline: { at: number; seg: Segment }[] = [];

  /**
   * Plays the parts in order: each part's notes [from, to) of the tune. Parts of a full
   * accompaniment follow straight on (gap 0); a one-pass tune pauses briefly between verses.
   */
  play(tune: Tune, parts: Segment[], o: PlayOptions, gap: number, onEnd: () => void) {
    this.stop();
    const Ctx =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new Error('This browser cannot play music');
    const ctx = (this.ctx = new Ctx());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0.18;
    master.connect(ctx.destination);

    const rate = (this.rate = o.speed / 100);
    const start = (this.start = ctx.currentTime + 0.15);
    let offset = 0;
    this.timeline = [];
    parts.forEach((seg, i) => {
      if (i) offset += seg.kind === 'verse' && parts[i - 1]!.kind === 'intro' && gap ? 0.6 : gap;
      this.timeline.push({ at: offset, seg });
      for (const n of tune.notes)
        if (n.time >= seg.from - 1e-6 && n.time < seg.to - 1e-6)
          this.note(n, start + (offset + n.time - seg.from) / rate, rate, o);
      offset += seg.to - seg.from;
    });
    this.timer = setTimeout(
      () => {
        this.stop();
        onEnd();
      },
      (start - ctx.currentTime + offset / rate) * 1000 + 300,
    );
  }

  /** Where the music is (lag seconds ago): the part playing and the tune time within it (null before it starts). */
  where(lag = 0): { index: number; seg: Segment; t: number } | null {
    if (!this.ctx || !this.timeline.length) return null;
    const played = (this.ctx.currentTime - lag - this.start) * this.rate;
    if (played < 0) return null;
    let i = 0;
    while (i + 1 < this.timeline.length && played >= this.timeline[i + 1]!.at) i++;
    const { at, seg } = this.timeline[i]!;
    return { index: i, seg, t: Math.min(seg.to, seg.from + played - at) };
  }

  private note(n: Note, at: number, rate: number, o: PlayOptions) {
    const ctx = this.ctx!;
    const f = freq(n.midi + o.transpose);
    const dur = Math.max(0.08, n.duration / rate);
    const peak = 0.25 + 0.5 * n.velocity;
    const env = ctx.createGain();
    env.connect(this.master!);
    const partials = o.voice === 'organ' ? [1, 2, 4] : [1, 2];
    partials.forEach((mult, i) => {
      const osc = ctx.createOscillator();
      osc.type = o.voice === 'organ' ? 'sine' : i === 0 ? 'triangle' : 'sine';
      osc.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.value = o.voice === 'organ' ? [0.6, 0.3, 0.15][i]! : [0.8, 0.2][i]!;
      osc.connect(g).connect(env);
      osc.start(at);
      osc.stop(at + dur + 0.3);
    });
    env.gain.setValueAtTime(0, at);
    if (o.voice === 'organ') {
      env.gain.linearRampToValueAtTime(peak, at + 0.02);
      env.gain.setValueAtTime(peak, at + dur);
      env.gain.linearRampToValueAtTime(0, at + dur + 0.08);
    } else {
      env.gain.linearRampToValueAtTime(peak, at + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, at + dur + 0.25);
    }
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const s of this.stops) clearTimeout(s);
    this.stops = [];
    if (this.ctx) void this.ctx.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.timeline = [];
  }
}
