import { describe, expect, it } from 'vitest';
import {
  TEMPLATES,
  runSheet,
  rightsFor,
  approvedBudget,
  budgetTotal,
  countdown,
  datedTasks,
  guestReminders,
  isActivePlan,
  overdue,
  renumber,
  type BudgetLine,
  type PlanTask,
} from '../../shared/planner';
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

  it('is for everyone (each sees the plans open to them) while it is switched on, and for nobody while off', async () => {
    const { PLANNER_ON } = await import('../../shared/roles');
    expect(screensFor(['member']).includes('planner')).toBe(PLANNER_ON);
    expect(screensFor(['member', 'admin']).includes('planner')).toBe(PLANNER_ON);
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

describe('projects and more templates', () => {
  const line = (id: string, amount: number, status: BudgetLine['status']): BudgetLine => ({
    id,
    item: id,
    amount,
    status,
    decidedBy: null,
    spent: null,
    requestId: null,
    whoIds: [],
    whoOthers: [],
  });
  it('counts the budget without rejected lines, and what the Elders approved', () => {
    const b = [
      line('a', 100, 'proposed'),
      line('b', 50, 'rejected'),
      line('c', 30, 'approved'),
      line('d', 20, 'bought'),
    ];
    expect(budgetTotal(b)).toBe(150);
    expect(approvedBudget(b)).toBe(50);
  });
  it('keeps a project active until it is done; an event until its day', () => {
    expect(isActivePlan({ kind: 'project', date: '2026-01-01', status: 'planning' }, '2026-12-16')).toBe(true);
    expect(isActivePlan({ kind: 'project', date: '2027-01-01', status: 'done' }, '2026-12-16')).toBe(false);
    expect(isActivePlan({ kind: 'event', date: '2026-12-01', status: 'planning' }, '2026-12-16')).toBe(false);
    expect(isActivePlan({ kind: 'event', date: '2026-12-31', status: 'ready' }, '2026-12-16')).toBe(true);
  });
  it('has the new templates, one of them a project', () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'Special Sabbath / Guest Speaker',
        'Conference / Camp Meeting',
        'Wedding / Dedication',
        'Memorial Service',
        'Funded project',
      ]),
    );
    expect(TEMPLATES.find((t) => t.name === 'Funded project')!.kind).toBe('project');
  });
  it('renumbers a programme so items sharing a number can still move', () => {
    const order = renumber([
      { id: 'b', order: 10 },
      { id: 'a', order: 10 },
      { id: 'c', order: 5 },
    ]);
    expect([...order.entries()]).toEqual([
      ['c', 10],
      ['a', 20],
      ['b', 30],
    ]);
  });
  it('gathers what people not on the app have to do', () => {
    const t = (id: string, who: string[], done = false): PlanTask => ({
      id,
      title: id,
      whoIds: [],
      whoOthers: who,
      due: null,
      done,
    });
    const g = guestReminders(
      [t('Bring the generator', ['Youth choir']), t('Old', ['Youth choir'], true)],
      [
        {
          id: 'p',
          order: 10,
          time: '20:00',
          item: 'Special song',
          whoIds: [],
          whoOthers: ['youth choir '],
          notes: null,
        },
      ],
      [],
    );
    expect(g).toHaveLength(1);
    expect(g[0]!.tasks.map((x) => x.title)).toEqual(['Bring the generator']);
    expect(g[0]!.parts.map((x) => x.item)).toEqual(['Special song']);
  });
});

describe('the run sheet', () => {
  it('counts items confirmed ready and done (a done item was ready)', () => {
    expect(runSheet([{ ready: true }, { done: true }, {}, { ready: false, done: false }])).toEqual({
      total: 4,
      ready: 2,
      done: 1,
    });
  });
  it('has an overnight template from 19:00, with the electricals to price', () => {
    const t = TEMPLATES.find((x) => x.name === 'Overnight prayer')!;
    expect(t.startTime).toBe('19:00');
    expect(t.programme.map((p) => p.item)).toContain('Intercession');
    expect(t.budget.map((b) => b.item)).toContain('Speakers ×2');
  });
});

describe('rights of one’s own lines', () => {
  it('gives the budget keeper their own lines too, and a contributor only those', () => {
    const plan = {
      members: {
        a: { name: 'A', role: 'Budget officer', rights: ['budget' as const] },
        b: { name: 'B', role: 'Budget contributor', rights: ['lines' as const] },
      },
    };
    expect(rightsFor(plan, 'a', false).has('lines')).toBe(true);
    expect([...rightsFor(plan, 'b', false)]).toEqual(['lines']);
    expect(rightsFor(plan, 'x', true).has('lines')).toBe(true);
  });
});

describe('a project waiting for its target date', () => {
  it('says so, and its reminders need no date', async () => {
    const { countdown, reminderText } = await import('../../shared/planner');
    expect(countdown('', '2026-12-16')).toBe('no target date yet');
    expect(
      reminderText(
        { tasks: [{ id: 't', title: 'Get quotations', due: null } as never], parts: [], buying: [] },
        {
          title: 'Church building painting',
          date: '',
        },
        'Martin',
      ).split('\n')[0],
    ).toBe('Dear Martin, a reminder for the Church building painting:');
  });
});

describe('hired, not bought', () => {
  it('reads a hire as hiring, and its reminder says Hire', async () => {
    const { lineWords, reminderText } = await import('../../shared/planner');
    expect(lineWords('Genset hire').doing).toBe('Hiring');
    expect(lineWords('Hired chairs ×50').done).toBe('Hired');
    expect(lineWords('Mixer ×1').doing).toBe('Buying');
    expect(lineWords('Chairs').who).toBe('Who buys it');
    const text = reminderText(
      { tasks: [], parts: [], buying: [{ item: 'Genset hire' } as never, { item: 'Candles' } as never] },
      { title: 'Overnight', date: '2026-12-31' },
      'Martin',
    );
    expect(text).toContain('• Hire: Genset hire');
    expect(text).toContain('• Buy: Candles');
  });
});

describe('the task tree', () => {
  it('nests items under their task, counts completed tasks, and adds up the money', async () => {
    const { taskTree, progressOf, planProgress, branchBudget, branchIds } = await import('../../shared/planner');
    const t = (id: string, extra: Record<string, unknown> = {}) =>
      ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;
    const tasks = [
      t('prog', { order: 10 }),
      t('prayer', { parentId: 'prog', order: 10, done: true, budget: 0 }),
      t('remarks', { parentId: 'prog', order: 20, budget: 50 }),
      t('adverts', { order: 20 }),
      t('radio', { parentId: 'adverts', order: 10, done: true, budget: 300 }),
      t('flyers', { parentId: 'adverts', order: 20, done: true, budget: 150 }),
      t('lost', { parentId: 'gone' }),
    ];
    const tree = taskTree(tasks);
    expect(tree.map((n) => n.task.id)).toEqual(['lost', 'prog', 'adverts']);
    expect(tree[1]!.children.map((n) => [n.task.id, n.depth])).toEqual([
      ['prayer', 1],
      ['remarks', 1],
    ]);
    expect(progressOf(tree[1]!)).toEqual({ done: 1, total: 2, pct: 50 });
    expect(progressOf(tree[2]!)).toEqual({ done: 2, total: 2, pct: 100 });
    expect(planProgress(tasks)).toEqual({ done: 3, total: 5, pct: 60 });
    expect(branchBudget(tree[2]!)).toBe(450);
    expect(branchIds(tasks, 'adverts').sort()).toEqual(['adverts', 'flyers', 'radio']);
  });
});

describe('WBS rollup, blockers, programme branch and scoped assignments', () => {
  it('rolls up leaf-only budgets, dates, progress and blockers cleanly', async () => {
    const { taskTree, branchBudget, rollupNode, rollupPlan, programmeItemsFromTree, assignedTasksFor } =
      await import('../../shared/planner');
    const t = (id: string, extra: Record<string, unknown> = {}) =>
      ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;

    const tasks = [
      // Programme subproject
      t('prog', { order: 10, role: 'programme', whoIds: ['p-mod'] }),
      t('open', { parentId: 'prog', order: 10, time: '19:00', done: true, confirmed: true, whoIds: ['p-mod'] }),
      t('word', {
        parentId: 'prog',
        order: 20,
        time: '21:00',
        whoIds: ['p-pastor'],
        budget: 800,
        quote: 'Fuel receipt',
      }),
      // Electricals subproject (stale manual parent budget 9999 must be ignored!)
      t('elec', { order: 20, budget: 9999, whoIds: ['p-sam'] }),
      t('gen', {
        parentId: 'elec',
        order: 10,
        due: '2026-12-14',
        whoIds: ['p-sam'],
        budget: 1800,
        quote: 'Kansanshi Hire',
        status: 'approved',
      }),
      t('bulbs', {
        parentId: 'elec',
        order: 20,
        due: '2026-12-16',
        done: true,
        whoIds: ['p-sam'],
        budget: 600,
        quote: 'Hardware shop',
        status: 'bought',
        spent: 580,
      }),
      t('mixer', {
        parentId: 'elec',
        order: 30,
        due: '2026-12-20',
        budget: 1200,
      }),
      t('dropped', {
        parentId: 'elec',
        order: 40,
        budget: 500,
        status: 'rejected',
      }),
    ];

    const tree = taskTree(tasks);
    const elec = tree.find((n) => n.task.id === 'elec')!;
    // Summary node ignores stale parent budget (9999) and rejected leaf (500): 1800 + 600 + 1200 = 3600
    expect(branchBudget(elec)).toBe(3600);

    const elecRoll = rollupNode(elec, { today: '2026-12-16', eventDate: '2026-12-18' });
    expect(elecRoll.isSummary).toBe(true);
    expect(elecRoll.est).toBe(3600);
    expect(elecRoll.approved).toBe(2400);
    expect(elecRoll.spent).toBe(580);
    expect(elecRoll.startDate).toBe('2026-12-14');
    expect(elecRoll.endDate).toBe('2026-12-20');
    expect(elecRoll.overdueCount).toBe(1); // gen (12-14 < 12-16)
    expect(elecRoll.lateAfterEventCount).toBe(1); // mixer (12-20 > 12-18)
    // The price given is the quote: the mixer, priced, waits for the Elders like the rest.
    expect(elecRoll.needQuoteCount).toBe(0);
    expect(elecRoll.waitingApprovalCount).toBe(1); // mixer
    expect(elecRoll.unassignedCount).toBe(2); // mixer + dropped
    expect(elecRoll.health).toBe('blocked');

    const whole = rollupPlan(tasks, { today: '2026-12-16', eventDate: '2026-12-18' });
    expect(whole.est).toBe(4400); // 3600 + 800
    expect(whole.waitingApprovalCount).toBe(2); // mixer and word (priced, proposed)
    expect(whole.waitingApprovalAmount).toBe(2000);
    expect(whole.blockers.some((b) => b.kind === 'waiting-approval' && b.audience === 'elder')).toBe(true);

    // ProgrammeSheet pulls ordered leaves from the programme branch
    expect(programmeItemsFromTree(tasks).map((x) => x.id)).toEqual(['open', 'word']);

    // Scoped mobile ownership: Sam owns elec so he gets elec + all its descendants
    expect(assignedTasksFor(tasks, 'p-sam').map((x) => x.id)).toEqual(['elec', 'gen', 'bulbs', 'mixer', 'dropped']);
    expect(assignedTasksFor(tasks, 'p-pastor').map((x) => x.id)).toEqual(['word']);
  });
});

describe('live run-sheet pacing and WBS budget lens', () => {
  it('computes schedule drift including overnight midnight rollover and identifies Up Next', async () => {
    const { runSheetPacing, pricedLeavesFromTree } = await import('../../shared/planner');
    const items = [
      { id: 'a', time: '23:50', done: true, doneTime: '00:05' },
      { id: 'b', time: '00:30', done: false },
    ];
    expect(runSheetPacing(items)).toEqual({
      status: 'behind',
      minutes: 15,
      label: 'Running 15 min behind',
      nextItemId: 'b',
    });
    expect(runSheetPacing([{ id: 'a', time: '19:00', done: true, doneTime: '19:03' }])).toEqual({
      status: 'on-time',
      minutes: 3,
      label: 'On time',
      nextItemId: null,
    });
    expect(runSheetPacing([{ id: 'a', time: '20:00', done: true, doneTime: '19:50' }])).toEqual({
      status: 'ahead',
      minutes: -10,
      label: '10 min ahead',
      nextItemId: null,
    });

    const t = (id: string, extra: Record<string, unknown> = {}) =>
      ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;
    const tasks = [
      t('elec', { order: 10, budget: 9999 }),
      t('gen', { parentId: 'elec', order: 10, budget: 1800 }),
      t('check', { parentId: 'elec', order: 20, budget: 0 }),
      t('fuel', { parentId: 'elec', order: 30, budget: 400, status: 'bought' }),
    ];
    expect(pricedLeavesFromTree(tasks).map((x) => x.id)).toEqual(['gen', 'fuel']);
  });
});

describe('background plan summary', () => {
  it('produces compact serializable summary metrics for plans/{id}', async () => {
    const { planSummaryFrom } = await import('../../shared/planner');
    const t = (id: string, extra: Record<string, unknown> = {}) =>
      ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;
    const sum = planSummaryFrom(
      [
        t('a', { done: true, budget: 500, quote: 'Shop A', status: 'bought', spent: 480 }),
        t('b', { budget: 1200, quote: 'Shop B', status: 'proposed' }),
      ],
      { today: '2026-12-16', eventDate: '2026-12-20' },
    );
    expect(sum).toEqual({
      pct: 50,
      done: 1,
      total: 2,
      est: 1700,
      approved: 500,
      spent: 480,
      overdueCount: 0,
      needQuoteCount: 0,
      waitingApprovalCount: 1,
      waitingApprovalAmount: 1200,
      health: 'attention',
      transport: 0,
    });
  });
});

describe('the programme and the budget come from the task tree', () => {
  const t = (id: string, extra: Record<string, unknown> = {}) =>
    ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;
  it('puts each programme item on one line, a rota with its names', async () => {
    const { programmeFromTree } = await import('../../shared/planner');
    const tasks = [
      t('prog', { title: 'Program', role: 'programme', order: 10 }),
      t('open', { title: 'Opening Prayer', parentId: 'prog', order: 10, time: '19:00' }),
      t('tr', { title: 'Translators Rosta', parentId: 'prog', order: 20 }),
      t('s1', { title: 'Br. Shadreck', parentId: 'tr', order: 10 }),
      t('s2', { title: 'Sr. Nyirongo', parentId: 'tr', order: 20 }),
      t('ads', { title: 'Advertise', order: 20 }),
    ];
    const p = programmeFromTree(tasks);
    expect(p.branch?.title).toBe('Program');
    expect(p.lines.map((l) => [l.task.title, l.names])).toEqual([
      ['Opening Prayer', []],
      ['Translators Rosta', ['Br. Shadreck', 'Sr. Nyirongo']],
    ]);
    expect(programmeFromTree([t('ads')]).branch).toBeNull();
  });
  it('gathers priced items under their top-level task', async () => {
    const { pricedByBranch } = await import('../../shared/planner');
    const tasks = [
      t('light', { title: 'Lighting', order: 10 }),
      t('bulbs', { parentId: 'light', order: 10, budget: 300 }),
      t('fans', { parentId: 'light', order: 20, budget: 900, status: 'approved' }),
      t('cables', { parentId: 'light', order: 30 }),
      t('hire', { title: 'Hire', order: 20 }),
      t('gen', { parentId: 'hire', order: 10, budget: 1800, status: 'bought', spent: 1700, hired: true }),
      t('ads', { title: 'Advertise', order: 30 }),
    ];
    expect(
      pricedByBranch(tasks).map((g) => [g.top.title, g.items.map((x) => x.id), g.est, g.approved, g.spent]),
    ).toEqual([
      ['Lighting', ['bulbs', 'fans'], 1200, 900, 0],
      ['Hire', ['gen'], 1800, 1800, 1700],
    ]);
  });
});

describe('the planner cards', () => {
  it('picks a card’s icon from its title, and adds up its items (with what needs transport)', async () => {
    const { tileIcon, itemsSummary } = await import('../../shared/planner');
    expect(
      ['Program', 'Advertise', 'Sound and Equipment', 'Lighting', 'Hire', 'Ushers Rosta', 'Anything'].map(tileIcon),
    ).toEqual(['programme', 'publish', 'mic', 'tip', 'bus', 'team', 'folder']);
    const t = (id: string, extra: Record<string, unknown> = {}) =>
      ({ id, title: id, due: null, done: false, whoIds: [], whoOthers: [], ...extra }) as never;
    const s = itemsSummary([
      t('a', { done: true, budget: 300, transport: true }),
      t('b', { budget: 150, status: 'rejected' }),
      t('c', { budget: 99.5, transport: true }),
    ]);
    expect([s.done, s.total, s.pct, s.budget, s.transport.map((x: { id: string }) => x.id)]).toEqual([
      1,
      3,
      33,
      399.5,
      ['a', 'c'],
    ]);
  });
});
