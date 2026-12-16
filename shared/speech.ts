/**
 * Reading aloud, the parts that need no browser: choosing the best voice, cleaning text for
 * the ear, and cutting it into pieces short enough to be read without stopping early.
 * (Some phones and Chrome stop a long utterance after about 15 seconds.)
 */

export interface VoiceInfo {
  name: string;
  lang: string;
}

// Children's voices on some systems ("Ana", "Maisie").
const CHILD = /\b(ana|maisie)\b/i;

/** Natural, neural and online voices sound like a person; most others like a machine. */
export const isNatural = (v: Pick<VoiceInfo, 'name'>) => /natural|neural|online|premium|enhanced/i.test(v.name);

/** Higher is better: natural voices first, then Google's; eSpeak and children's voices last. */
export function voiceQuality(v: VoiceInfo): number {
  let q = 40;
  if (/natural|neural/i.test(v.name)) q = 100;
  else if (/online/i.test(v.name)) q = 90;
  else if (/premium|enhanced/i.test(v.name)) q = 85;
  else if (/^google/i.test(v.name)) q = 70;
  else if (/^microsoft/i.test(v.name)) q = 35;
  if (/espeak/i.test(v.name)) q = 5;
  if (CHILD.test(v.name)) q -= 60;
  // English as spoken in Zambia and around it, and in Britain, before American.
  if (/^en[-_](GB|ZA|KE|NG|TZ|ZM|ZW)/i.test(v.lang)) q += 4;
  else if (/^en[-_](US|AU|IE|CA)/i.test(v.lang)) q += 3;
  return q;
}

/** English voices, best first (all voices when there is no English one). */
export function rankVoices<T extends VoiceInfo>(voices: readonly T[]): T[] {
  const en = voices.filter((v) => /^en\b/i.test(v.lang));
  return [...(en.length ? en : voices)].sort((a, b) => voiceQuality(b) - voiceQuality(a));
}

/** A short name for a picker: "Ryan Natural (en-GB)". */
export function voiceLabel(v: VoiceInfo): string {
  const name = v.name
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s*Online\s*\(Natural\)/i, ' Natural')
    .replace(/\s*-\s*English.*$/i, '')
    .trim();
  return `${name || 'Voice'} (${v.lang})`;
}

/**
 * Text as it should sound: "LORD" and "GOD" (small capitals in print) read as words, not
 * spelt out; the KJV's [added words] without brackets. What is on screen is unchanged.
 */
export function forSpeech(text: string): string {
  return text
    .replace(/[[\]]/g, '')
    .replace(/\bLORD'S\b/g, "Lord's")
    .replace(/\bLORD\b/g, 'Lord')
    .replace(/\bGOD\b/g, 'God')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cuts text into sentences, and long sentences at ; : then , so no piece is over `max`. */
export function speechPieces(text: string, max = 190): string[] {
  const clean = forSpeech(text);
  if (!clean) return [];
  const out: string[] = [];
  for (const sentence of clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [clean]) {
    const s = sentence.trim();
    if (!s) continue;
    if (s.length <= max) {
      out.push(s);
      continue;
    }
    for (const part of s.split(/(?<=[;:])\s+/)) {
      if (part.length <= max) {
        out.push(part);
        continue;
      }
      let buf = '';
      for (const clause of part.split(/(?<=,)\s+|\s+/)) {
        if (buf && `${buf} ${clause}`.length > max) {
          out.push(buf);
          buf = clause;
        } else buf = buf ? `${buf} ${clause}` : clause;
      }
      if (buf) out.push(buf);
    }
  }
  return out;
}

/**
 * Bible names that plain (robotic) voices say badly, spelt as they sound. Only for those
 * voices: natural and downloaded voices say them well already, and respelling would make
 * them sound choppy.
 */
const SOUNDS: [RegExp, string][] = [
  [/\bUz\b/g, 'Uzz'],
  [/\bSabeans\b/g, 'Sabeeans'],
  [/\bChaldeans\b/g, 'Kal deeans'],
  [/\beschewed\b/gi, 'eschood'],
  [/\bnought\b/gi, 'nawt'],
  [/\bshe asses\b/gi, 'she-asses'],
];
export const respell = (text: string) => SOUNDS.reduce((t, [re, to]) => t.replace(re, to), text);
