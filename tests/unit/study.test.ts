import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../../shared/bible';
import type { SermonNote } from '../../shared/library';
import { hasStudy, leaderPlan, linkRefs, plain, studyOf, type Block } from '../../shared/study';

const note = (over: Partial<SermonNote> = {}): SermonNote => ({
  id: 'n1',
  date: '2026-12-12',
  service: 'Sabbath Service',
  sermonTitle: 'Ready for the Long Wait',
  preacher: 'Elder Banda',
  readings: 'Matthew 25:1-13',
  prayerPoints: 'Keep our lamps burning\nGive us oil for the delay',
  notes: null,
  leadersOnly: false,
  ...over,
});
const refsIn = (text: string) => linkRefs(text).filter((p) => p.ref);
const textOf = (b: Block) => (b.kind === 'list' ? b.items.map(plain) : plain(b.pieces));

describe('Bible references in text', () => {
  it('links full names, short forms and verse ranges', () => {
    const r = refsIn('Read Matt 25:1-13, then 1 Cor 13:4–7, Ps 23:6 and Romans 8.');
    expect(r.map((p) => p.text)).toEqual(['Matt 25:1-13', '1 Cor 13:4–7', 'Ps 23:6', 'Romans 8']);
    expect(r[0]!.ref).toEqual({ book: 40, chapter: 25, verse: 1, to: 13 });
    expect(r[1]!.ref).toEqual({ book: 46, chapter: 13, verse: 4, to: 7 });
    expect(r[3]!.ref).toEqual({ book: 45, chapter: 8, verse: undefined });
  });
  it('keeps the text around a link', () => {
    expect(plain(linkRefs('As in John 3:16, God loved.'))).toBe('As in John 3:16, God loved.');
  });
  it('does not link hymns, chapters that do not exist, or ordinary words', () => {
    expect(refsIn('Song 214 and Hymn 100')).toEqual([]);
    expect(refsIn('Song of Solomon 9:1')).toEqual([]);
    expect(refsIn('mark 10 minutes for numbers 3')).toEqual([]);
    expect(refsIn('Ps 151:1')).toEqual([]);
  });
  it('knows every book’s chapters', () => {
    expect(CHAPTERS).toHaveLength(66);
    expect(CHAPTERS.reduce((a, b) => a + b, 0)).toBe(1189);
  });
});

describe('notes as a study', () => {
  it('sorts a pasted summary into idea, programme, sections, takeaways and prayer', () => {
    const s = studyOf(
      note({
        notes: [
          'Theme: Private devotion sustains public witness.',
          '09:00 - Opening prayer by Deacon Phiri',
          '09:15 - Hymn 214',
          '1. The lamp and the oil',
          'Everyone carried a lamp, as in Matthew 25:1-4.',
          '- The lamp is what others see',
          '- The oil is daily time with God',
          '> "Give us of your oil; for our lamps are gone out."',
          'TAKEAWAYS',
          '- Guard your quiet time',
          '- Readiness cannot be borrowed',
          'Prayer points:',
          '- Forgive us for relying on routine',
          '- Keep our lamps burning',
        ].join('\n'),
      }),
    );
    expect(plain(s.bigIdea!)).toBe('Private devotion sustains public witness.');
    expect(s.takeaways.map(plain)).toEqual(['Guard your quiet time', 'Readiness cannot be borrowed']);
    expect(s.prayerPoints.map(plain)).toEqual([
      'Keep our lamps burning',
      'Give us oil for the delay',
      'Forgive us for relying on routine',
    ]);
    const point = s.sections.find((x) => x.title === '1. The lamp and the oil')!;
    expect(point.blocks.map((b) => b.kind)).toEqual(['p', 'list', 'quote']);
    expect(point.blocks[0]!.kind === 'p' && point.blocks[0].pieces.some((p) => p.ref?.book === 40)).toBe(true);
    const prog = s.sections.find((x) => x.kind === 'programme')!;
    expect(textOf(prog.blocks[0]!)).toEqual(['09:00 - Opening prayer by Deacon Phiri', '09:15 - Hymn 214']);
  });

  it('keeps a numbered list as a list, not as headings', () => {
    const s = studyOf(note({ notes: 'What we learn\n1. Pray daily\n2. Serve faithfully\n3. Wait with hope' }));
    expect(s.sections).toHaveLength(1);
    expect(s.sections[0]!.blocks).toHaveLength(2);
    expect(textOf(s.sections[0]!.blocks[1]!)).toEqual(['Pray daily', 'Serve faithfully', 'Wait with hope']);
  });

  it('keeps every line it does not recognise as a paragraph', () => {
    const s = studyOf(note({ prayerPoints: null, notes: 'First thought.\n\nSecond thought, from Job 1:21.' }));
    expect(s.sections.map((x) => x.title)).toEqual(['Notes']);
    expect(s.sections[0]!.blocks.map(textOf)).toEqual(['First thought.', 'Second thought, from Job 1:21.']);
  });

  it('prefers the Elders’ own big idea and takeaways', () => {
    const s = studyOf(
      note({ bigIdea: 'Stay watchful.', takeaways: '- Pray daily\nServe faithfully', notes: 'Summary: ignored' }),
    );
    expect(plain(s.bigIdea!)).toBe('Stay watchful.');
    expect(s.takeaways.map(plain)).toEqual(['Pray daily', 'Serve faithfully']);
    expect(s.sections.flatMap((x) => x.blocks.map(textOf))).toEqual(['Summary: ignored']);
  });

  it('says when there is more than the card shows', () => {
    expect(hasStudy(note())).toBe(false);
    expect(hasStudy(note({ notes: 'x' }))).toBe(true);
    expect(hasStudy(note({ takeaways: 'x' }))).toBe(true);
    expect(studyOf(note()).minutes).toBe(1);
  });
});

describe('pausing to pray, and leading the study', () => {
  const notes = [
    '1. The lamp and the oil',
    'Everyone carried a lamp.',
    'Pray: Lord, fill us with your Spirit.',
    '2. When the bridegroom tarries',
    'They all slept, and the wait was long. The cry came at midnight.',
    'Let us pray: Keep us ready.',
  ].join('\n');
  it('keeps "Pray:" lines as a prayer after their part', () => {
    const s = studyOf(note({ notes }));
    expect(s.sections.map((x) => x.prayer?.map(plain))).toEqual([
      ['Lord, fill us with your Spirit.'],
      ['Keep us ready.'],
    ]);
    expect(s.sections[0]!.blocks.map(textOf)).toEqual(['Everyone carried a lamp.']);
  });
  it('plans 45 minutes: opening, the parts, takeaways and prayer', () => {
    const s = studyOf(note({ notes, takeaways: 'Stay ready' }));
    const plan = leaderPlan(s);
    expect(plan.map((p) => p.id)).toEqual(['open', 's1', 's2', 'apply', 'close']);
    expect(plan.reduce((n, p) => n + p.minutes, 0)).toBe(45);
    expect(plan[2]!.minutes).toBeGreaterThanOrEqual(plan[1]!.minutes);
    expect(leaderPlan(s, 30).reduce((n, p) => n + p.minutes, 0)).toBe(30);
  });
});
