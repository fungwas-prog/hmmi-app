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
  const notes = once(
    midi.tracks
      .flatMap((t) => t.notes)
      .map((n) => ({ time: n.time, duration: n.duration, midi: n.midi, velocity: n.velocity })),
  );
  const length = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0);
  return { notes, length };
}

/**
 * Each note once. The SDA Hymnal files carry every voice two or three times (one copy for each
 * instrument of the original recording): played as written, a phone sounds three times the
 * notes for the same music, and its sound engine falls behind and crackles.
 */
export function once(notes: Note[]): Note[] {
  // (For reading only: built and thrown away here.)
  const seen: Record<string, Note> = {};
  for (const n of notes) {
    // The same pitch starting within a 200th of a second is the same note.
    const k = `${Math.round(n.time * 200)}:${n.midi}`;
    const had = seen[k];
    if (!had) seen[k] = { ...n };
    else {
      had.duration = Math.max(had.duration, n.duration);
      had.velocity = Math.max(had.velocity, n.velocity);
    }
  }
  return Object.values(seen).sort((a, b) => a.time - b.time || a.midi - b.midi);
}

const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** How far ahead notes are handed to the audio engine, and how often (Version 55's approach). */
const AHEAD = 0.5;
const TICK_MS = 50;

export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private events: { at: number; note: Note }[] = [];
  private next = 0;
  private end = 0;
  private start = 0;
  private rate = 1;
  private timeline: { at: number; seg: Segment }[] = [];

  /**
   * Creates (once) and wakes the audio engine. Call it straight from the tap on Play,
   * before anything is awaited: phones only let sound start from a tap.
   */
  unlock(): AudioContext {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) throw new Error('This browser cannot play music');
      this.ctx = new Ctx({ latencyHint: 'playback' });
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  /**
   * Plays the parts in order: each part's notes [from, to) of the tune. Parts of a full
   * accompaniment follow straight on (gap 0); a one-pass tune pauses briefly between verses.
   * Notes are handed to the audio engine a moment before they sound, never all at once:
   * scheduling a whole hymn up front can take longer than its first notes on a slow phone,
   * and those notes are then silent.
   */
  play(tune: Tune, parts: Segment[], o: PlayOptions, gap: number, onEnd: () => void) {
    this.stop();
    const ctx = this.unlock();
    const master = (this.master = ctx.createGain());
    // Thick arrangements play each note softer, so the sum never clips (Version 55).
    master.gain.value = 0.18 * Math.min(1, 4 / polyphony(tune));
    master.connect(ctx.destination);

    this.rate = o.speed / 100;
    let offset = 0;
    this.timeline = [];
    this.events = [];
    parts.forEach((seg, i) => {
      if (i) offset += seg.kind === 'verse' && parts[i - 1]!.kind === 'intro' && gap ? 0.6 : gap;
      this.timeline.push({ at: offset, seg });
      for (const n of tune.notes)
        if (n.time >= seg.from - 1e-6 && n.time < seg.to - 1e-6)
          this.events.push({ at: offset + n.time - seg.from, note: n });
      offset += seg.to - seg.from;
    });
    this.events.sort((a, b) => a.at - b.at);
    this.next = 0;
    this.end = offset;
    // If the engine is still waking, its clock waits too, so nothing is lost.
    this.start = ctx.currentTime + 0.1;
    const tick = () => {
      if (!this.ctx || this.ctx !== ctx) return;
      const now = ctx.currentTime;
      while (this.next < this.events.length) {
        const ev = this.events[this.next]!;
        const at = this.start + ev.at / this.rate;
        if (at > now + AHEAD) break;
        // A note whose moment has passed (the phone was busy) is skipped, not crammed in.
        if (at >= now - 0.05) this.note(ev.note, at, this.rate, o);
        this.next++;
      }
      if (this.next >= this.events.length && now > this.start + this.end / this.rate + 0.3) {
        this.stop();
        onEnd();
      }
    };
    tick();
    this.ticker = setInterval(tick, TICK_MS);
  }

  /** How far through the performance the music is, 0 to 1 (0 when stopped). */
  progress(): number {
    if (!this.ctx || !this.master || !this.end) return 0;
    return Math.max(0, Math.min(1, ((this.ctx.currentTime - this.start) * this.rate) / this.end));
  }

  /** Where the music is (lag seconds ago): the part playing and the tune time within it (null before it starts). */
  where(lag = 0): { index: number; seg: Segment; t: number } | null {
    if (!this.ctx || !this.master || !this.timeline.length) return null;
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

  /** Stops at once (a short fade, no click). The audio engine is kept for the next hymn. */
  stop() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    const m = this.master;
    if (m && this.ctx) {
      const t = this.ctx.currentTime;
      m.gain.cancelScheduledValues(t);
      m.gain.setValueAtTime(m.gain.value, t);
      m.gain.linearRampToValueAtTime(0, t + 0.06);
      setTimeout(() => m.disconnect(), 120);
    }
    this.master = null;
    this.timeline = [];
    this.events = [];
  }
}

/** How many notes usually sound together (the 90th percentile), as Version 55 measures it. */
export function polyphony(tune: Tune): number {
  const ev: [number, number][] = [];
  for (const n of tune.notes) ev.push([n.time, 1], [n.time + n.duration, -1]);
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let c = 0;
  const counts = ev.map((e) => (c += e[1])).sort((a, b) => a - b);
  return counts[Math.floor(counts.length * 0.9)] || 4;
}
