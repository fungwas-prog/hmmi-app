import { describe, expect, it } from 'vitest';
import { TEMPLATES, budgetTotal, countdown, datedTasks, overdue, type PlanTask } from '../../shared/planner';
import { screensFor } from '../../shared/roles';

describe('the Planner', () => {
  it('starts a crossover plan with its programme and tasks dated back from the night', () => {
    const cross = TEMPLATES.find((t) => t.name === 'Crossover night')!;
    expect(cross.programme.map((p) => p.item)).toContain('Countdown');
    const tasks = datedTasks(cross, '2026-12-31', '2026-12-14');
    expect(tasks[0]).toEqual({ title: 'Confirm the preacher and programme', due: '2026-12-14' });
    expect(tasks.find((t) => t.title.startsWith('Generator'))!.due).toBe('2026-12-26');
  });

  it('counts down, totals the budget and finds late tasks', () => {
    expect(countdown('2026-12-31', '2026-12-14')).toBe('in 17 days');
    expect(countdown('2026-12-15', '2026-12-14')).toBe('tomorrow');
    expect(countdown('2026-12-10', '2026-12-14')).toBe('4 days ago');
    const line = {
      status: 'proposed' as const,
      decidedBy: null,
      spent: null,
      requestId: null,
      whoIds: [],
      whoOthers: [],
    };
    expect(
      budgetTotal([
        { ...line, id: 'a', item: 'x', amount: 100.1 },
        { ...line, id: 'b', item: 'y', amount: 50.2 },
      ]),
    ).toBe(150.3);
    const t = (id: string, due: string | null, done = false): PlanTask => ({
      id,
      title: id,
      whoIds: [],
      whoOthers: [],
      due,
      done,
    });
    expect(
      overdue([t('a', '2026-12-10'), t('b', '2026-12-20'), t('c', '2026-12-01', true), t('d', null)], '2026-12-14').map(
        (x) => x.id,
      ),
    ).toEqual(['a']);
  });

  it('is for everyone (each sees the plans open to them)', () => {
    expect(screensFor(['member'])).toContain('planner');
  });

  it('gives each role on the team its rights, and shows each part to whom it should', async () => {
    const { rightsFor, seesPart } = await import('../../shared/planner');
    const plan = {
      open: true,
      show: { programme: 'everyone' as const, tasks: 'team' as const, budget: 'team' as const },
      members: {
        lead: { name: 'L', role: 'Project lead', rights: ['lead' as const] },
        mod: { name: 'M', role: 'Moderator', rights: ['programme' as const] },
        sparky: { name: 'E', role: 'Electrician', rights: [] },
      },
    };
    expect([...rightsFor(plan, 'lead', false)]).toContain('budget');
    expect([...rightsFor(plan, 'mod', false)]).toEqual(['programme']);
    expect(rightsFor(plan, 'sparky', false).size).toBe(0);
    expect(rightsFor(plan, 'nobody', true).has('team')).toBe(true);
    expect(seesPart(plan, 'programme', 'nobody', false)).toBe(true);
    expect(seesPart(plan, 'budget', 'nobody', false)).toBe(false);
    expect(seesPart(plan, 'budget', 'sparky', false)).toBe(true);
    expect(seesPart({ ...plan, open: false }, 'programme', 'nobody', false)).toBe(false);
  });
});

describe('planner reminders', () => {
  it('gathers what each person has to do', async () => {
    const { remindersFor, reminderText, whoLine } = await import('../../shared/planner');
    const tasks = [
      { id: 't1', title: 'Generator and fuel', due: '2026-12-26', done: false, whoIds: ['joe'], whoOthers: [] },
      { id: 't2', title: 'Decorations', due: null, done: true, whoIds: ['joe'], whoOthers: [] },
    ];
    const programme = [
      { id: 'p1', order: 20, time: '22:15', item: 'Word (sermon)', notes: null, whoIds: ['eli'], whoOthers: [] },
      {
        id: 'p2',
        order: 10,
        time: '20:00',
        item: 'Opening prayer',
        notes: null,
        whoIds: ['joe'],
        whoOthers: ['Guest'],
      },
    ];
    const budget = [
      {
        id: 'b1',
        item: 'Fuel',
        amount: 600,
        status: 'approved' as const,
        decidedBy: 'Eli',
        spent: null,
        requestId: null,
        whoIds: ['joe'],
        whoOthers: [],
      },
      {
        id: 'b2',
        item: 'Cake',
        amount: 300,
        status: 'proposed' as const,
        decidedBy: null,
        spent: null,
        requestId: null,
        whoIds: ['joe'],
        whoOthers: [],
      },
    ];
    const r = remindersFor(tasks, programme, budget);
    const joe = r.find((x) => x.personId === 'joe')!;
    expect(joe.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(joe.parts.map((p) => p.id)).toEqual(['p2']);
    expect(joe.buying.map((b) => b.id)).toEqual(['b1']);
    expect(reminderText(joe, { title: 'Crossover Night Service', date: '2026-12-31' }, 'Joe')).toBe(
      [
        'Dear Joe, a reminder for the Crossover Night Service on Thursday 31 December:',
        '• Generator and fuel (by 26/12)',
        '• 20:00 Opening prayer',
        '• Buy: Fuel',
        'Thank you and God bless. – HMMI',
      ].join('\n'),
    );
    expect(whoLine(programme[1]!, (id) => ({ joe: 'Joe Mwale' })[id])).toBe('Joe Mwale, Guest');
  });
});
