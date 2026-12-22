/// <reference lib="webworker" />
/**
 * A downloaded reading voice (Piper), off the main thread so the page never freezes:
 * text → speech sounds (eSpeak NG) → audio (the voice model, run by ONNX Runtime) → WAV.
 * Every file comes from /voice/ on our own site; the service worker keeps them offline.
 */
import * as ort from 'onnxruntime-web/wasm';
import { createPiperPhonemize } from './piper-phonemize.js';

const BASE = '/voice/';
// Only the .wasm comes from /voice/; its loader is bundled with the worker.
ort.env.wasm.wasmPaths = { wasm: `${BASE}ort/ort-wasm-simd-threaded.wasm` };
// More threads need a cross-origin isolated page, which the app is not.
ort.env.wasm.numThreads = 1;

interface VoiceConfig {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  phoneme_id_map: Record<string, number[]>;
  speaker_id_map?: Record<string, number>;
}
interface Phonemizer {
  callMain(args: string[]): void;
}

let phonemizer: Promise<Phonemizer> | null = null;
let printed: string[] = [];
interface Voice {
  config: VoiceConfig;
  session: ort.InferenceSession;
}
/** The voices in memory, the one used last at the end. Two: a narrator and a second speaker
 * take turns, and loading a voice again at every turn would be seconds of silence. */
const loaded = new Map<string, Voice>();
const KEEP = 2;

function phonemize(): Promise<Phonemizer> {
  return (phonemizer ??= createPiperPhonemize({
    print: (line: string) => printed.push(line),
    printErr: () => {},
    noInitialRun: true,
    locateFile: (file: string) => BASE + file,
  }) as Promise<Phonemizer>);
}

/** Lets go of the voices used longest ago (their memory too), until `keep` are left. */
async function letGo(keep: number) {
  for (const [id, v] of loaded) {
    if (loaded.size <= keep) return;
    loaded.delete(id);
    await v.session.release().catch(() => {});
  }
}
async function load(id: string): Promise<Voice> {
  const had = loaded.get(id);
  if (had) {
    loaded.delete(id);
    loaded.set(id, had);
    return had;
  }
  await letGo(KEEP - 1);
  const config = (await (await fetch(`${BASE}${id}.onnx.json`)).json()) as VoiceConfig;
  const open = async () => {
    const model = await (await fetch(`${BASE}${id}.onnx`)).arrayBuffer();
    return ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
  };
  // A phone without the memory for two voices keeps one at a time.
  const session = await open().catch(async (err: unknown) => {
    if (!loaded.size) throw err;
    await letGo(0);
    return open();
  });
  const v = { config, session };
  loaded.set(id, v);
  return v;
}

/** The speech without the silence the voice leaves around it, but for a natural breath. */
function trim(pcm: Float32Array, rate: number): Float32Array {
  const quiet = 0.01;
  let from = 0;
  let to = pcm.length - 1;
  while (from < to && Math.abs(pcm[from]!) < quiet) from++;
  while (to > from && Math.abs(pcm[to]!) < quiet) to--;
  if (from >= to) return pcm;
  return pcm.subarray(Math.max(0, from - Math.round(rate * 0.03)), Math.min(pcm.length, to + Math.round(rate * 0.12)));
}

/** Sound ids for one sentence, numbered by the voice's own table (^ start, _ between, $ end). */
async function soundIds(text: string, config: VoiceConfig): Promise<number[]> {
  const ph = await phonemize();
  printed = [];
  ph.callMain(['-l', config.espeak.voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  const out = JSON.parse(printed.join('')) as { phonemes: string[] | string[][] };
  const map = config.phoneme_id_map;
  const pad = map['_']![0]!;
  const ids = [map['^']![0]!, pad];
  for (const p of out.phonemes.flat()) {
    const id = map[p]?.[0];
    if (id !== undefined) ids.push(id, pad);
  }
  ids.push(map['$']![0]!);
  return ids;
}

function wav(pcm: Float32Array, rate: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i]!)) * 0x7fff, true);
  return view.buffer;
}

/** `sid`: which speaker, in a voice with many (the character voices). */
async function speak(id: string, text: string, sid = 0): Promise<ArrayBuffer> {
  const v = await load(id);
  const ids = await soundIds(text, v.config);
  const { noise_scale, length_scale, noise_w } = v.config.inference;
  const result = await v.session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([noise_scale, length_scale, noise_w]), [3]),
    ...(Object.keys(v.config.speaker_id_map ?? {}).length
      ? { sid: new ort.Tensor('int64', BigInt64Array.from([BigInt(sid)]), [1]) }
      : {}),
  });
  const rate = v.config.audio.sample_rate;
  return wav(trim(result.output!.data as Float32Array, rate), rate);
}

// One request at a time, in order: { n, id, text, sid } → { n, wav } or { n, error }.
// { drop: n } passes over every request up to n not yet begun (the reading was stopped).
let queue = Promise.resolve();
let dropped = 0;
self.onmessage = (e: MessageEvent<{ n: number; id: string; text: string; sid?: number } | { drop: number }>) => {
  if ('drop' in e.data) {
    dropped = e.data.drop;
    return;
  }
  const { n, id, text, sid } = e.data;
  queue = queue.then(() =>
    (n <= dropped ? Promise.reject(new Error('Not needed any more')) : speak(id, text, sid)).then(
      (audio) => self.postMessage({ n, wav: audio }, [audio]),
      (err: unknown) => self.postMessage({ n, error: String(err) }),
    ),
  );
};
