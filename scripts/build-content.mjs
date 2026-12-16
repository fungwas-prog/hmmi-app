#!/usr/bin/env node
/**
 * Publishes the hymn content with the app, from content/ into public/content/:
 *   hymns-<hash>.json   both hymnals in one file, named by its contents
 *   tunes/cis/<n>.mid   tunes/sdah/<nnn>.mid   tunes/elder/<1908 n>.mid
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
for (const book of ['cis', 'sdah', 'elder']) {
  const files = readdirSync(join(SRC, 'tunes', book)).filter((f) => f.endsWith('.mid'));
  tunes[book] = files.map((f) => Number(f.replace('.mid', ''))).sort((a, b) => a - b);
  for (const f of files) tuneBytes += statSync(join(SRC, 'tunes', book, f)).size;
}

// Bible: content/bible/<TR>/<NN>.json -> public/content/bible/<TR>/<NN>.json, KJV with words of Christ.
const bible = {};
// Who speaks in the KJV, verse by verse (scripts/kjv-voices.ts, reviewed by hand where unsure).
const kjvVoices = (() => {
  try {
    return JSON.parse(readFileSync(join(SRC, 'bible/KJV-voices.json'), 'utf8'));
  } catch {
    return {};
  }
})();
const red = (() => {
  try {
    return JSON.parse(readFileSync(join(SRC, 'bible/KJV-words-of-christ.json'), 'utf8'));
  } catch {
    return {};
  }
})();
for (const tr of ['KJV', 'BSB']) {
  let files;
  try {
    files = readdirSync(join(SRC, 'bible', tr))
      .filter((f) => /^\d\d\.json$/.test(f))
      .sort();
  } catch {
    continue;
  }
  if (files.length === 0) continue;
  mkdirSync(join(OUT, 'bible', tr), { recursive: true });
  const h = createHash('sha256');
  const books = [];
  let bytes = 0;
  for (const f of files) {
    const n = Number(f.slice(0, 2));
    const book = JSON.parse(readFileSync(join(SRC, 'bible', tr, f), 'utf8'));
    // The words-of-Christ file counts books from 0 (Matthew = 39).
    if (tr === 'KJV' && red[String(n - 1)]) book.red = red[String(n - 1)];
    if (tr === 'KJV' && kjvVoices[String(n)]) book.voices = kjvVoices[String(n)];
    // The BSB marks speech with quotation marks; which verses hold the words of Christ comes
    // from the KJV's red letters, so his words can have their own voice (shared/cast.ts).
    if (tr === 'BSB' && red[String(n - 1)])
      book.christ = Object.fromEntries(
        Object.entries(red[String(n - 1)]).map(([chapter, verses]) => [chapter, Object.keys(verses).map(Number)]),
      );
    const text = JSON.stringify(book);
    writeFileSync(join(OUT, 'bible', tr, f), text);
    h.update(text);
    bytes += Buffer.byteLength(text);
    books.push({ book: n, name: book.n, chapters: book.c.length });
  }
  bible[tr] = { version: h.digest('hex').slice(0, 12), bytes, books };
}

const manifest = {
  bible,
  hymns: { file: hymnsFile, bytes: Buffer.byteLength(hymnal), version: hash, cis: cis.length, sdah: sdah.length },
  tunes: { ...tunes, bytes: tuneBytes },
};
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest));
console.log(
  `content: Bible ${
    Object.entries(bible)
      .map(([t, b]) => `${t} ${b.books.length} books`)
      .join(', ') || 'none'
  }; ${hymnsFile} (${cis.length} + ${sdah.length} hymns), ${tunes.cis.length + tunes.sdah.length + tunes.elder.length} tunes, ${(tuneBytes / 1e6).toFixed(1)} MB`,
);

await import('./build-voices.mjs');
