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
import { storedVoices, synthesize, voiceManifest, type PiperVoice } from './voice/piper';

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
  options: [] as VoiceOption[],
  /** Downloadable voices on offer, and those on this phone. */
  offered: [] as PiperVoice[],
  stored: [] as string[],
});

let webVoices: SpeechSynthesisVoice[] = [];
let phoneVoices: { index: number; name: string; lang: string }[] = [];

function rebuild() {
  const piper = speech.offered
    .filter((v) => speech.stored.includes(v.id))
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
  speech.options = [...piper, ...phone, ...web];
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

/** Whether anything here can read aloud. */
export const canSpeak = () => native || 'speechSynthesis' in window || speech.stored.length > 0;

// Speech made by a downloaded voice, kept for the next few pieces.
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, not shown on screen
const made = new Map<string, Promise<Blob>>();
function make(id: string, text: string): Promise<Blob> {
  const key = `${id}|${text}`;
  let p = made.get(key);
  if (!p) {
    p = synthesize(id, text);
    p.catch(() => made.delete(key));
    made.set(key, p);
    while (made.size > 8) made.delete(made.keys().next().value!);
  }
  return p;
}
const piperOf = (key: string) => (key.startsWith('piper:') ? key.slice(6) : null);
const piperId = () => piperOf(speech.choice);

/** Gets the next text ready while the current one is read (downloaded voices only). */
export function prepare(text: string) {
  const id = piperId();
  const first = speechPieces(text)[0];
  if (id && first) void make(id, first).catch(() => {});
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
export function say(text: string, rate: number, voiceKey = speech.choice): Reading {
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
        const blob = await make(id, pieces[i]!);
        if (i + 1 < pieces.length) void make(id, pieces[i + 1]!).catch(() => {});
        if (stopped) return;
        await play(blob, rate, (h) => (halt = h));
      }
    } else if (native) {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      const voice = voiceKey.startsWith('phone:') ? Number(voiceKey.slice(6)) : phoneVoices[0]?.index;
      halt = () => void TextToSpeech.stop().catch(() => {});
      for (const text of pieces) {
        if (stopped) return;
        await TextToSpeech.speak({ text, lang: 'en-GB', rate, voice });
      }
    } else if ('speechSynthesis' in window) {
      const uri = voiceKey.startsWith('web:') ? voiceKey.slice(4) : null;
      const voice = webVoices.find((v) => v.voiceURI === uri) ?? webVoices[0] ?? null;
      halt = () => speechSynthesis.cancel();
      for (const text of pieces) {
        if (stopped) return;
        await utter(text, rate, voice);
      }
    } else throw new Error('Reading aloud is not available here');
  })();
  return {
    done,
    stop() {
      stopped = true;
      halt();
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
function utter(text: string, rate: number, voice: SpeechSynthesisVoice | null): Promise<void> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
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
    timer = setTimeout(check, Math.max(2500, (text.length / (13 * rate)) * 1000 + 2500));
    speechSynthesis.speak(u);
  });
}
