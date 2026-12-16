import { describe, expect, it } from 'vitest';
import { forSpeech, isNatural, rankVoices, speechPieces, voiceLabel, voiceQuality } from '../../shared/speech';

describe('choosing a voice', () => {
  const voices = [
    { name: 'eSpeak English', lang: 'en-GB' },
    { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US' },
    { name: 'Google UK English Male', lang: 'en-GB' },
    { name: 'Microsoft Ryan Online (Natural) - English (United Kingdom)', lang: 'en-GB' },
    { name: 'Microsoft Ana Online (Natural) - English (United States)', lang: 'en-US' },
    { name: 'Français', lang: 'fr-FR' },
  ];
  it('puts natural voices first and children’s voices and eSpeak last', () => {
    expect(rankVoices(voices).map((v) => v.name.split(' ')[1])).toEqual(['Ryan', 'UK', 'Ana', 'David', 'English']);
    expect(rankVoices([{ name: 'Français', lang: 'fr-FR' }])).toHaveLength(1);
  });
  it('prefers English as spoken nearby and in Britain', () => {
    expect(voiceQuality({ name: 'Google', lang: 'en-ZA' })).toBeGreaterThan(
      voiceQuality({ name: 'Google', lang: 'en-US' }),
    );
  });
  it('gives a short name', () => {
    expect(voiceLabel(voices[3]!)).toBe('Ryan Natural (en-GB)');
    expect(isNatural(voices[3]!)).toBe(true);
  });
});

describe('text for the ear', () => {
  it('reads LORD and GOD as words and drops the KJV brackets', () => {
    expect(forSpeech("The LORD [is] my shepherd; the LORD'S house and GOD's grace.")).toBe(
      "The Lord is my shepherd; the Lord's house and God's grace.",
    );
  });
  it('cuts long passages into pieces that are read without stopping early', () => {
    const v =
      'And he said unto them, Go ye into all the world, and preach the gospel to every creature; he that believeth and is baptized shall be saved, but he that believeth not shall be damned, and these signs shall follow them that believe.';
    const parts = speechPieces(v, 120);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(120);
    expect(parts.join(' ')).toBe(forSpeech(v));
  });
  it('keeps short sentences whole and returns nothing for empty text', () => {
    expect(speechPieces('Jesus wept. Amen!')).toEqual(['Jesus wept.', 'Amen!']);
    expect(speechPieces('  ')).toEqual([]);
  });
});

describe('names for plain voices', () => {
  it('spells hard Bible names as they sound', async () => {
    const { respell } = await import('../../shared/speech');
    expect(respell('a man in the land of Uz; the Sabeans and the Chaldeans')).toBe(
      'a man in the land of Uzz; the Sabeeans and the Kal deeans',
    );
    expect(respell('Uzziah')).toBe('Uzziah');
  });
});
