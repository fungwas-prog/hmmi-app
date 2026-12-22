/**
 * Reading aloud, shared by the Bible and the Study: one voice choice for both, kept on the
 * phone. Three kinds of voice:
 *   - a downloaded voice (Piper, from our own site; web app only), the most natural;
 *   - on the Android app, the phone's own voices (its text-to-speech engine);
 *   - in a browser, the browser's voices, best first.
 * Text is read a short piece at a time, so no phone stops a long sentence early.
 */
import { Capacitor } from '@capacitor/core';
import { isNatural, rankVoices, respell, speechPieces, voiceLabel } from '../../shared/speech';
import { CAST, PITCH, type Role } from '../../shared/cast';
import { dropWaiting, storedVoices, synthesize, voiceManifest, type PiperVoice } from './voice/piper';

const KEY = 'hmmi:voice';
export const native = Capacitor.isNativePlatform();

export interface VoiceOption {
  key: string; // 'piper:<id>' | 'phone:<index>' | 'web:<voiceURI>'
  label: string;
  group: 'Downloaded' | 'This phone' | 'This browser';
}

export const speech = $state({
  /** '' = the best voice available. */
  choice: localStorage.getItem(KEY) ?? '',
  /** A second voice for the words of Christ in the KJV; '' = the same voice (off). */
  christ: localStorage.getItem(`${KEY}-christ`) ?? '',
  /** Character voices in the BSB: who speaks gets their own voice. */
  cast: localStorage.getItem(`${KEY}-cast`) === 'on',
  options: [] as VoiceOption[],
  /** Downloadable voices on offer, and those on this phone. */
  offered: [] as PiperVoice[],
  stored: [] as string[],
  /** The next words are still being made (a slow phone, or the first use of a voice). */
  waiting: false,
});

let webVoices: SpeechSynthesisVoice[] = [];
let phoneVoices: { index: number; name: string; lang: string }[] = [];

function rebuild() {
  const piper = speech.offered
    .filter((v) => speech.stored.includes(v.id) && !v.cast)
    .map((v): VoiceOption => ({ key: `piper:${v.id}`, label: `${v.label} (downloaded)`, group: 'Downloaded' }));
  const phone = phoneVoices.map((v): VoiceOption => ({
    key: `phone:${v.index}`,
    label: voiceLabel(v),
    group: 'This phone',
  }));
  const web = webVoices.map((v): VoiceOption => ({
    key: `web:${v.voiceURI}`,
    label: voiceLabel(v),
    group: 'This browser',
  }));
  // Some phones and browsers list the same voice twice; each is offered once.
  const all = [...piper, ...phone, ...web];
  speech.options = all.filter((o, i) => all.findIndex((x) => x.key === o.key) === i);
}

/** Refreshes the downloaded voices (after one is added or removed). */
export async function refreshDownloaded() {
  if (native) return;
  speech.offered = (await voiceManifest())?.voices ?? [];
  speech.stored = await storedVoices();
  if (speech.choice.startsWith('piper:') && !speech.stored.includes(speech.choice.slice(6))) setVoice('');
  if (speech.christ.startsWith('piper:') && !speech.stored.includes(speech.christ.slice(6))) setChristVoice('');
  rebuild();
}

let started = false;
/** Loads the voices once (they arrive late in some browsers). */
export function loadVoices() {
  if (started) return;
  started = true;
  if (native) {
    void import('@capacitor-community/text-to-speech').then(async ({ TextToSpeech }) => {
      const { voices } = await TextToSpeech.getSupportedVoices().catch(() => ({ voices: [] }));
      const all = voices.map((v, index) => ({ index, name: v.name, lang: v.lang }));
      phoneVoices = rankVoices(all);
      rebuild();
    });
    return;
  }
  if ('speechSynthesis' in window) {
    const load = () => {
      webVoices = rankVoices(speechSynthesis.getVoices());
      rebuild();
    };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  }
  void refreshDownloaded();
}

export function setVoice(key: string) {
  speech.choice = key;
  if (key) localStorage.setItem(KEY, key);
  else localStorage.removeItem(KEY);
}

export function setChristVoice(key: string) {
  speech.christ = key;
  if (key) localStorage.setItem(`${KEY}-christ`, key);
  else localStorage.removeItem(`${KEY}-christ`);
}

export function setCast(on: boolean) {
  speech.cast = on;
  if (on) localStorage.setItem(`${KEY}-cast`, 'on');
  else localStorage.removeItem(`${KEY}-cast`);
}

const WOMAN_VOICE = /female|woman|zira|susan|hazel|libby|sonia|serena|karen|samantha|moira|tessa|fiona|victoria|kate/i;
const MAN_VOICE = /\bmale|david|george|ryan|daniel|thomas|alex|fred|oliver|james|arthur|mark/i;
/**
 * The voice for a speaker in the BSB: from the character voices when downloaded; else the
 * reading voice for the narrator, the Words of Christ voice for Jesus, a man's or woman's
 * voice on this phone when one is named so, or the same voice higher or lower.
 */
export function castVoice(role: Role): { key: string; pitch: number } {
  const many = speech.offered.find((v) => v.cast && speech.stored.includes(v.id));
  if (many) return { key: `piper:${many.id}#${CAST[role]}`, pitch: 1 };
  if (role === 'narrator') return { key: speech.choice, pitch: 1 };
  if (role === 'jesus' && speech.christ) return { key: speech.christ, pitch: 1 };
  const want = role === 'woman' || role === 'innerWoman' ? WOMAN_VOICE : role === 'jesus' ? null : MAN_VOICE;
  const named = want
    ? [
        ...webVoices.map((v) => ({ key: `web:${v.voiceURI}`, name: v.name })),
        ...phoneVoices.map((v) => ({ key: `phone:${v.index}`, name: v.name })),
      ].filter((v) => v.key !== speech.choice && want.test(v.name) && !(want === MAN_VOICE && WOMAN_VOICE.test(v.name)))
    : [];
  const pick = named[role.startsWith('inner') ? 1 % Math.max(1, named.length) : 0];
  // A downloaded reading voice cannot change its pitch: then the phone's voice is used.
  const base = speech.choice.startsWith('piper:') ? '' : speech.choice;
  return pick ? { key: pick.key, pitch: 1 } : { key: base, pitch: PITCH[role] };
}

/** Whether anything here can read aloud. */
export const canSpeak = () => native || 'speechSynthesis' in window || speech.stored.length > 0;

// Speech made by a downloaded voice, kept for the next few pieces.
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, not shown on screen
const made = new Map<string, Promise<Blob>>();
// Those still being made.
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- not shown on screen
const making = new Map<string, Promise<Blob>>();
/** Pieces made ahead of the one being read; more are kept, to read a verse again. */
const AHEAD = 6;
const KEPT = 16;
function make(id: string, text: string): Promise<Blob> {
  const key = `${id}|${text}`;
  let p = made.get(key);
  if (!p) {
    const { voice, sid } = split(id);
    p = synthesize(voice, text, sid);
    const mine = p;
    making.set(key, mine);
    const over = () => {
      if (making.get(key) === mine) making.delete(key);
    };
    p.then(over, () => {
      over();
      if (made.get(key) === mine) made.delete(key);
    });
    made.set(key, p);
    while (made.size > KEPT) made.delete(made.keys().next().value!);
  }
  return p;
}
const piperOf = (key: string) => (key.startsWith('piper:') ? key.slice(6) : null);
/** 'en_GB-vctk-medium#95' → the voice and its speaker. */
const split = (id: string) => {
  const [voice, sid] = id.split('#');
  return { voice: voice!, sid: sid ? Number(sid) : undefined };
};

/**
 * Gets what comes next ready while the current words are read (downloaded voices only), each
 * part in the voice that will read it. Call it after `say`, so the words needed now are made
 * first.
 */
export function prepare(parts: { text: string; key?: string }[]) {
  let left = AHEAD;
  for (const { text, key } of parts) {
    const id = piperOf(key ?? speech.choice);
    if (!id) continue;
    for (const piece of speechPieces(text)) {
      if (left-- <= 0) return;
      void make(id, piece).catch(() => {});
    }
  }
}
/** Forgets what was asked for and not yet made, so the next reading starts at once. */
function drop() {
  for (const key of making.keys()) made.delete(key);
  making.clear();
  dropWaiting();
}

export interface Reading {
  /** Resolves when the text has been read, or when it is stopped. */
  done: Promise<void>;
  stop(): void;
}

/** Waits, unless the reading is stopped first. */
export const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/**
 * Reads text aloud at a rate (0.8 slow – 1.2 fast) with the chosen voice, or with `voice`
 * (a key from the options, e.g. for the words of Christ).
 */
export function say(text: string, rate: number, voiceKey = speech.choice, pitch = 1): Reading {
  let stopped = false;
  let halt = () => {};
  const id = piperOf(voiceKey);
  // Plain (robotic) browser voices get hard names spelt as they sound; natural, Google,
  // phone and downloaded voices say them well already.
  const webVoice = webVoices.find((v) => `web:${v.voiceURI}` === voiceKey) ?? webVoices[0];
  const plainVoice = !id && !native && !!webVoice && !isNatural(webVoice) && !/^google/i.test(webVoice.name);
  const pieces = speechPieces(plainVoice ? respell(text) : text);
  const done = (async () => {
    if (!pieces.length) return;
    if (id) {
      for (let i = 0; i < pieces.length && !stopped; i++) {
        const ready = make(id, pieces[i]!);
        if (i + 1 < pieces.length) void make(id, pieces[i + 1]!).catch(() => {});
        // Said on screen when it takes long, so a wait is not taken for the end.
        const slow = setTimeout(() => (speech.waiting = true), 600);
        let blob: Blob;
        try {
          blob = await ready;
        } catch (err) {
          if (stopped) return;
          throw err;
        } finally {
          clearTimeout(slow);
          if (!stopped) speech.waiting = false;
        }
        if (stopped) return;
        await play(blob, rate, (h) => (halt = h));
      }
    } else if (native) {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      const voice = voiceKey.startsWith('phone:') ? Number(voiceKey.slice(6)) : phoneVoices[0]?.index;
      halt = () => void TextToSpeech.stop().catch(() => {});
      for (const text of pieces) {
        if (stopped) return;
        await TextToSpeech.speak({ text, lang: 'en-GB', rate, pitch, voice });
      }
    } else if ('speechSynthesis' in window) {
      const uri = voiceKey.startsWith('web:') ? voiceKey.slice(4) : null;
      const voice = webVoices.find((v) => v.voiceURI === uri) ?? webVoices[0] ?? null;
      halt = () => speechSynthesis.cancel();
      for (const text of pieces) {
        if (stopped) return;
        await utter(text, rate, voice, pitch);
      }
    } else throw new Error('Reading aloud is not available here');
  })();
  return {
    done,
    stop() {
      stopped = true;
      speech.waiting = false;
      halt();
      if (id) drop();
    },
  };
}

function play(blob: Blob, rate: number, onhalt: (h: () => void) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(blob);
    const audio = new Audio(src);
    audio.playbackRate = rate;
    const end = () => {
      URL.revokeObjectURL(src);
      resolve();
    };
    audio.onended = end;
    audio.onerror = () => {
      URL.revokeObjectURL(src);
      reject(new Error('The voice could not play'));
    };
    onhalt(() => {
      audio.pause();
      end();
    });
    audio.play().catch(reject);
  });
}

/** One piece with the browser's voice. Some phones never say they finished: a watchdog does. */
function utter(text: string, rate: number, voice: SpeechSynthesisVoice | null, pitch = 1): Promise<void> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    u.pitch = pitch;
    u.lang = voice?.lang ?? 'en-GB';
    if (voice) u.voice = voice;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      resolve();
    };
    u.onend = end;
    u.onerror = end;
    const check = () => {
      if (!speechSynthesis.speaking && !speechSynthesis.pending) end();
      else timer = setTimeout(check, 1500);
    };
    // Once it has begun, look often: a finish the browser does not report is not a long silence.
    u.onstart = () => {
      let quiet = 0;
      const look = () => {
        if (over) return;
        quiet = speechSynthesis.speaking || speechSynthesis.pending ? 0 : quiet + 1;
        if (quiet >= 2) end();
        else setTimeout(look, 200);
      };
      setTimeout(look, 400);
    };
    timer = setTimeout(check, Math.max(2500, (text.length / (13 * rate)) * 1000 + 2500));
    speechSynthesis.speak(u);
  });
}
