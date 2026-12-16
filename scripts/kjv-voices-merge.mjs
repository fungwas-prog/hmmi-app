#!/usr/bin/env node
/**
 * Takes reviewed KJV verses ([{ ref: "book chapter:verse", parts: [[voice, text], …] }, …])
 * into content/bible/KJV-voices-checked.json, which scripts/kjv-voices.ts prefers over its
 * own guesses. A verse is taken only if its parts join to the KJV text exactly.
 * Usage: node scripts/kjv-voices-merge.mjs reviewed1.json [reviewed2.json …]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ROLES = new Set(['narrator', 'jesus', 'god', 'man', 'woman', 'innerMan', 'innerWoman']);
const OUT = 'content/bible/KJV-voices-checked.json';
const checked = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const books = {};
const kjv = (b) =>
  (books[b] ??= JSON.parse(readFileSync(`content/bible/KJV/${String(b).padStart(2, '0')}.json`, 'utf8')).c);

let taken = 0;
const refused = [];
for (const file of process.argv.slice(2)) {
  for (const { ref, parts } of JSON.parse(readFileSync(file, 'utf8'))) {
    const [b, cv] = ref.split(' ');
    const [c, v] = cv.split(':');
    const verse = kjv(Number(b))[Number(c) - 1]?.[Number(v) - 1];
    const joined = parts.map((p) => p[1]).join('');
    if (verse === undefined || joined !== verse || !parts.every((p) => ROLES.has(p[0]) && p[1].length)) {
      refused.push(ref);
      continue;
    }
    // [voice, end], neighbours with the same voice merged.
    const spans = [];
    let end = 0;
    for (const [role, text] of parts) {
      end += text.length;
      if (spans.at(-1)?.[0] === role) spans.at(-1)[1] = end;
      else spans.push([role, end]);
    }
    ((checked[b] ??= {})[c] ??= {})[v] = spans;
    taken++;
  }
}
writeFileSync(OUT, JSON.stringify(checked));
console.log(
  `Reviewed verses taken: ${taken}${refused.length ? `; refused (text does not match): ${refused.join(', ')}` : ''}`,
);
