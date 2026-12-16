#!/usr/bin/env node
/**
 * Publishes the downloadable reading voices with the web app, into public/voice/:
 *   ort/ort-wasm-simd-threaded.wasm   ONNX Runtime (MIT, Microsoft), from node_modules
 *   piper_phonemize.wasm / .data      Piper's phonemizer with eSpeak NG (see CREDITS.txt)
 *   <voice>.onnx / .onnx.json         the voices, fetched once from the Piper project and
 *                                     checked against the checksums below
 *   manifest.json, CREDITS.txt
 * Everything is served from our own site; nothing is loaded from elsewhere at run time.
 * The Android app leaves public/voice/ out (vite.config.ts) and uses the phone's voices.
 * Run by build-content.mjs. public/voice/ is generated, not committed; voices are cached
 * in .cache/voices/ so they are fetched only once per machine.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'public/voice';
const CACHE = '.cache/voices';
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

// Only voices whose recordings may be shared (checked on each voice's model card).
const VOICES = [
  {
    id: 'en_GB-cori-medium',
    path: 'en/en_GB/cori/medium',
    sha256: '2e0a55e140de672aa19b182602b407607bd2e6c35fc6020c0b1516053c02e995',
    label: 'Cori',
    about: 'British English, woman',
    credit:
      'Cori Samuel, LibriVox volunteer reader; Hi-Fi Multi-Speaker English TTS Dataset (NVIDIA), CC BY 4.0; Piper voice by the Open Home Foundation.',
  },
  {
    id: 'en_GB-northern_english_male-medium',
    path: 'en/en_GB/northern_english_male/medium',
    sha256: '41199d55776c142c151e018cf77bea80ca5f01b7b834f81cd781df5b751bf2fb',
    label: 'Northern English',
    about: 'British English, man',
    credit:
      'Crowdsourced UK and Ireland English Dialect speech data (OpenSLR 83, Google), CC BY-SA 4.0; Piper voice by the Open Home Foundation.',
  },
  {
    // 109 speakers in one model: the Bible's characters (BSB), see shared/cast.ts.
    id: 'en_GB-vctk-medium',
    path: 'en/en_GB/vctk/medium',
    sha256: 'fc3d92d266b1a6c03af2a38215e0eee430ca7fb360f641d7c3dcb17c7670c0f3',
    label: 'Character voices',
    about: 'a voice for each speaker in the Bible (BSB)',
    cast: true,
    credit:
      'CSTR VCTK Corpus (University of Edinburgh, 109 speakers of English), CC BY 4.0; Piper voice by the Open Home Foundation.',
  },
];

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

async function fetchTo(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

rmSync(OUT, { recursive: true, force: true });
if (process.env.CAPACITOR_BUILD === 'true') {
  console.log('Voices: none in the Android app (it uses the phone’s own voices)');
  process.exit(0);
}
mkdirSync(join(OUT, 'ort'), { recursive: true });
mkdirSync(CACHE, { recursive: true });

const engine = [
  ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.wasm'],
  ['node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.wasm', 'piper_phonemize.wasm'],
  ['node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.data', 'piper_phonemize.data'],
];
for (const [from, to] of engine) copyFileSync(from, join(OUT, to));
const size = (f) => statSync(join(OUT, f)).size;

const voices = [];
for (const v of VOICES) {
  const model = join(CACHE, `${v.id}.onnx`);
  const config = join(CACHE, `${v.id}.onnx.json`);
  if (!existsSync(model) || sha(model) !== v.sha256) {
    console.log(`Fetching the ${v.label} voice…`);
    await fetchTo(`${HF}/${v.path}/${v.id}.onnx`, model);
    if (sha(model) !== v.sha256) throw new Error(`${v.id}: the voice does not match its checksum`);
  }
  if (!existsSync(config)) await fetchTo(`${HF}/${v.path}/${v.id}.onnx.json`, config);
  copyFileSync(model, join(OUT, `${v.id}.onnx`));
  copyFileSync(config, join(OUT, `${v.id}.onnx.json`));
  const { sha256: _s, path: _p, ...rest } = v;
  voices.push({ ...rest, files: [`${v.id}.onnx`, `${v.id}.onnx.json`], bytes: size(`${v.id}.onnx`) });
}

const engineFiles = engine.map(([, to]) => to);
writeFileSync(
  join(OUT, 'manifest.json'),
  JSON.stringify({ engine: { files: engineFiles, bytes: engineFiles.reduce((n, f) => n + size(f), 0) }, voices }),
);
writeFileSync(
  join(OUT, 'CREDITS.txt'),
  [
    'Reading voices in the HMMI Activity Book',
    '',
    'Piper text-to-speech (MIT): https://github.com/rhasspy/piper',
    'Piper phonemizer for the web (MIT): https://github.com/diffusion-studio/piper-wasm',
    '  It contains eSpeak NG (GPL-3.0-or-later), source: https://github.com/espeak-ng/espeak-ng',
    'ONNX Runtime Web (MIT, Microsoft): https://github.com/microsoft/onnxruntime',
    '',
    ...voices.map((v) => `${v.label} (${v.about}): ${v.credit}`),
    '',
  ].join('\n'),
);
console.log(
  `Voices: ${voices.map((v) => v.label).join(', ')}; engine ${(size(engineFiles[0]) / 1e6).toFixed(0)} MB + phonemizer`,
);
