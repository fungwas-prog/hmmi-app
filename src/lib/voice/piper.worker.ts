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
let voice: { id: string; config: VoiceConfig; session: Promise<ort.InferenceSession> } | null = null;

function phonemize(): Promise<Phonemizer> {
  return (phonemizer ??= createPiperPhonemize({
    print: (line: string) => printed.push(line),
    printErr: () => {},
    noInitialRun: true,
    locateFile: (file: string) => BASE + file,
  }) as Promise<Phonemizer>);
}

async function load(id: string) {
  if (voice?.id === id) return voice;
  const config = (await (await fetch(`${BASE}${id}.onnx.json`)).json()) as VoiceConfig;
  const session = fetch(`${BASE}${id}.onnx`)
    .then((r) => r.arrayBuffer())
    .then((model) => ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] }));
  voice = { id, config, session };
  return voice;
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
  const session = await v.session;
  const result = await session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([noise_scale, length_scale, noise_w]), [3]),
    ...(Object.keys(v.config.speaker_id_map ?? {}).length
      ? { sid: new ort.Tensor('int64', BigInt64Array.from([BigInt(sid)]), [1]) }
      : {}),
  });
  return wav(result.output!.data as Float32Array, v.config.audio.sample_rate);
}

// One request at a time, in order: { n, id, text, sid } → { n, wav } or { n, error }.
let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<{ n: number; id: string; text: string; sid?: number }>) => {
  const { n, id, text, sid } = e.data;
  queue = queue.then(() =>
    speak(id, text, sid).then(
      (audio) => self.postMessage({ n, wav: audio }, [audio]),
      (err: unknown) => self.postMessage({ n, error: String(err) }),
    ),
  );
};
