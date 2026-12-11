/**
 * A small hymn player: reads a MIDI tune and plays it through Web Audio with
 * an organ or piano voice. Speed, key, number of verses and an intro (the end
 * of the tune, as in Version 55) can be set.
 */
import { Midi } from '@tonejs/midi';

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

/** Where the intro starts: the note nearest 75% of the way through (Version 55). */
export function introStart(tune: Tune): number {
  const target = tune.length * 0.75;
  let best = 0;
  for (const n of tune.notes) if (Math.abs(n.time - target) < Math.abs(best - target)) best = n.time;
  return best;
}

const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stops: ReturnType<typeof setTimeout>[] = [];

  /** Plays the tune; calls onVerse(0 = intro, 1..n) as each part starts, and onEnd at the end. */
  play(tune: Tune, o: PlayOptions, onVerse: (v: number) => void, onEnd: () => void) {
    this.stop();
    const Ctx =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) throw new Error('This browser cannot play music');
    const ctx = (this.ctx = new Ctx());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0.18;
    master.connect(ctx.destination);

    const rate = o.speed / 100;
    const start = ctx.currentTime + 0.15;
    let offset = 0;
    const parts: { from: number; label: number }[] = [];
    if (o.intro) {
      const from = introStart(tune);
      parts.push({ from: offset, label: 0 });
      for (const n of tune.notes) if (n.time >= from) this.note(n, start + (offset + n.time - from) / rate, rate, o);
      offset += tune.length - from + 0.6;
    }
    for (let v = 1; v <= o.verses; v++) {
      parts.push({ from: offset, label: v });
      for (const n of tune.notes) this.note(n, start + (offset + n.time) / rate, rate, o);
      offset += tune.length + 0.4;
    }
    for (const p of parts)
      this.stops.push(setTimeout(() => onVerse(p.label), (start - ctx.currentTime + p.from / rate) * 1000));
    this.timer = setTimeout(
      () => {
        this.stop();
        onEnd();
      },
      (start - ctx.currentTime + offset / rate) * 1000,
    );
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
  }
}
