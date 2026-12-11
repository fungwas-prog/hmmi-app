#!/usr/bin/env node
/**
 * Publishes the hymn content with the app, from content/ into public/content/:
 *   hymns-<hash>.json   both hymnals in one file, named by its contents
 *   tunes/cis/<n>.mid   tunes/sdah/<nnn>.mid
 *   manifest.json       what is available, with sizes, so phones know what to fetch
 * Run by `npm run build` (prebuild). public/content/ is generated, not committed.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = 'content';
const OUT = 'public/content';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'tunes'), { recursive: true });

const cis = JSON.parse(readFileSync(join(SRC, 'hymns/cis.json'), 'utf8'));
const sdah = JSON.parse(readFileSync(join(SRC, 'hymns/sdah.json'), 'utf8'));
const hymnal = JSON.stringify({ cis, sdah });
const hash = createHash('sha256').update(hymnal).digest('hex').slice(0, 12);
const hymnsFile = `hymns-${hash}.json`;
writeFileSync(join(OUT, hymnsFile), hymnal);

cpSync(join(SRC, 'tunes'), join(OUT, 'tunes'), { recursive: true });
const tunes = {};
let tuneBytes = 0;
for (const book of ['cis', 'sdah']) {
  const files = readdirSync(join(SRC, 'tunes', book)).filter((f) => f.endsWith('.mid'));
  tunes[book] = files.map((f) => Number(f.replace('.mid', ''))).sort((a, b) => a - b);
  for (const f of files) tuneBytes += statSync(join(SRC, 'tunes', book, f)).size;
}

const manifest = {
  hymns: { file: hymnsFile, bytes: Buffer.byteLength(hymnal), version: hash, cis: cis.length, sdah: sdah.length },
  tunes: { ...tunes, bytes: tuneBytes },
};
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest));
console.log(
  `content: ${hymnsFile} (${cis.length} + ${sdah.length} hymns), ${tunes.cis.length + tunes.sdah.length} tunes, ${(tuneBytes / 1e6).toFixed(1)} MB`,
);
