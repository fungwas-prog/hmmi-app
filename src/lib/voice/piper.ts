/**
 * Downloadable reading voices (Piper), served from /voice/ on our own site.
 * A voice is downloaded only when the person asks, into the phone's cache (the same cache the
 * service worker reads /voice/ from), so it then works with no signal. Not on the Android app,
 * which uses the phone's own voices.
 */
export const VOICE_CACHE = 'hmmi-voice-v1';
const BASE = '/voice/';

export interface PiperVoice {
  id: string;
  label: string;
  about: string;
  credit: string;
  files: string[];
  bytes: number;
  /** Many speakers in one (the character voices), not a reading voice of its own. */
  cast?: boolean;
}
export interface VoiceManifest {
  engine: { files: string[]; bytes: number };
  voices: PiperVoice[];
}

const url = (file: string) => new URL(BASE + file, location.href).href;

let manifest: Promise<VoiceManifest | null> | null = null;
/** The voices on offer (null where there are none, e.g. in the Android app); offline, the saved list. */
export function voiceManifest(): Promise<VoiceManifest | null> {
  return (manifest ??= fetch(url('manifest.json'))
    .then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))))
    .catch(async () =>
      'caches' in self ? await (await caches.open(VOICE_CACHE)).match(url('manifest.json')) : undefined,
    )
    .then((r) => (r?.headers.get('Content-Type')?.includes('json') ? (r.json() as Promise<VoiceManifest>) : null))
    .catch(() => null));
}
const has = async (cache: Cache, files: string[]) =>
  (await Promise.all(files.map((f) => cache.match(url(f))))).every(Boolean);

/** The voices already on this phone. */
export async function storedVoices(): Promise<string[]> {
  const m = await voiceManifest();
  if (!m || !('caches' in self)) return [];
  const cache = await caches.open(VOICE_CACHE);
  if (!(await has(cache, m.engine.files))) return [];
  const out: string[] = [];
  for (const v of m.voices) if (await has(cache, v.files)) out.push(v.id);
  return out;
}

/** How much a voice still needs to download (the engine comes with the first voice). */
export async function downloadSize(id: string): Promise<number> {
  const m = await voiceManifest();
  const v = m?.voices.find((x) => x.id === id);
  if (!m || !v) return 0;
  const cache = await caches.open(VOICE_CACHE);
  return v.bytes + ((await has(cache, m.engine.files)) ? 0 : m.engine.bytes);
}

/** Downloads a voice (and the engine, the first time), reporting 0–100. */
export async function downloadVoice(id: string, progress: (pct: number) => void): Promise<void> {
  const m = await voiceManifest();
  const v = m?.voices.find((x) => x.id === id);
  if (!m || !v) throw new Error('This voice is not available');
  // Ask the browser to keep it (not to clear it when space runs low).
  await navigator.storage?.persist?.().catch(() => false);
  const cache = await caches.open(VOICE_CACHE);
  const files: string[] = [];
  for (const f of [...m.engine.files, ...v.files]) if (!(await cache.match(url(f)))) files.push(f);
  const total = (await downloadSize(id)) || 1;
  let done = 0;
  for (const f of files) {
    const res = await fetch(url(f), { cache: 'no-store' });
    if (!res.ok || !res.body) throw new Error(`Could not download (${res.status})`);
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value);
      done += value.length;
      progress(Math.min(99, Math.round((done / total) * 100)));
    }
    const type = res.headers.get('Content-Type') ?? 'application/octet-stream';
    await cache.put(
      url(f),
      new Response(new Blob(parts as BlobPart[], { type }), { headers: { 'Content-Type': type } }),
    );
  }
  // The list of voices too, so the phone knows what it has when there is no signal.
  await cache.add(url('manifest.json')).catch(() => {});
  progress(100);
}

/** Removes a voice; the engine goes with the last one. */
export async function removeVoice(id: string): Promise<void> {
  const m = await voiceManifest();
  const v = m?.voices.find((x) => x.id === id);
  if (!m || !v) return;
  const cache = await caches.open(VOICE_CACHE);
  await Promise.all(v.files.map((f) => cache.delete(url(f))));
  if (!(await storedVoices()).length) await Promise.all(m.engine.files.map((f) => cache.delete(url(f))));
}

// The worker that turns text into speech.
let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (b: Blob) => void; fail: (e: Error) => void }>();
function engine(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ n: number; wav?: ArrayBuffer; error?: string }>) => {
    const w = waiting.get(e.data.n);
    waiting.delete(e.data.n);
    if (e.data.wav) w?.ok(new Blob([e.data.wav], { type: 'audio/wav' }));
    else w?.fail(new Error(e.data.error ?? 'The voice could not read this'));
  };
  return worker;
}

/** Speech for a sentence, as a WAV file (`sid`: the speaker, in the character voices). */
export function synthesize(id: string, text: string, sid?: number): Promise<Blob> {
  const n = ++seq;
  return new Promise((ok, fail) => {
    waiting.set(n, { ok, fail });
    engine().postMessage({ n, id, text, sid });
  });
}

/** The reading was stopped or moved on: speech asked for and not yet begun is not made. */
export function dropWaiting() {
  if (worker && waiting.size) worker.postMessage({ drop: seq });
}
