import { describe, expect, it } from 'vitest';
import {
  Tree,
  addMinutes,
  answerOf,
  askText,
  asks,
  blockers,
  cardFrom,
  checkText,
  dueSoon,
  freshCopy,
  listOf,
  listText,
  owners,
  placesLeft,
  wantedText,
  takeOf,
  costOf,
  editIdsFor,
  facts,
  guessType,
  nameForms,
  moveBlocked,
  moveTargets,
  normName,
  nudgeText,
  jobOf,
  liveDates,
  placeCard,
  planState,
  qtyFromTitle,
  stateOf,
  program,
  taskFields,
  transportOf,
  waNumber,
  type Card,
} from '../../shared/cards';
import type { PlanTask } from '../../shared/planner';

const task = (t: Partial<PlanTask> & Record<string, unknown>): PlanTask & Record<string, unknown> => ({
  id: 'x',
  title: 'Item',
  due: null,
  done: false,
  whoIds: [],
  whoOthers: [],
  ...t,
});
const card = (t: Partial<PlanTask> & Record<string, unknown>, inProg = false): Card => cardFrom(task(t), inProg);

describe('cards', () => {
  it('reads tasks from before the cards: programme items, prices and people', () => {
    const p = card({ id: 'p', title: 'Opening prayer', time: '21:00', whoIds: ['p-joe'], confirmed: true }, true);
    expect(p.type).toBe('program');
    expect(p.time).toBe('21:00');
    const named = cardFrom(task({ whoIds: ['p-joe'], confirmed: true }), false, () => 'Joe Mwale');
    expect(named.people).toMatchObject([{ personId: 'p-joe', name: 'Joe Mwale', confirmed: 'Yes' }]);
    const paint = card({ title: 'Paint 20 L', budget: 750 });
    expect(paint.type).toBe('general');
    expect(costOf(paint)).toBe(750);
  });

  it('works out cost by type, and what is missing', () => {
    const hire = card({ type: 'hire', d: { hireAmt: 900, fuel: 150 } });
    expect(costOf(hire)).toBe(1050);
    expect(blockers(hire)).toEqual(['No day of use', 'Needs someone']);
    const buy = card({ type: 'purchase', d: { qty: 4, unit: 25 }, due: '2026-12-20' });
    expect(costOf(buy)).toBe(100);
    expect(blockers(buy)).toEqual(['Needs someone']);
    const prog = card({
      type: 'program',
      time: '21:00',
      d: { end: '21:15' },
      people: [
        { id: 'a', personId: null, name: 'Br. Tembo', confirmed: 'Yes', needsT: true, tAmt: null },
        { id: 'b', personId: null, name: 'Sr. Mumbi', confirmed: 'No', needsT: false, tAmt: null },
      ],
    });
    expect(blockers(prog)).toEqual(['1 declined', '1 of 2 confirmed', 'No transport amount']);
    expect(blockers({ ...prog, done: true })).toEqual([]);
    const permit = card({ type: 'permit', d: { authority: 'Police', pstatus: 'Pending' }, whoOthers: ['Dcn Banda'] });
    expect(blockers(permit)).toEqual(['Not approved']);
  });

  it('rolls costs, payments and blockers up the tree, and a parent takes its date from below', () => {
    const tree = new Tree([
      card({ id: 'a', title: 'Sound', type: 'general' }),
      card({
        id: 'b',
        parentId: 'a',
        type: 'hire',
        d: { hireAmt: 900, useDay: '2026-12-31' },
        whoOthers: ['Tembo'],
        spent: 400,
      }),
      card({ id: 'c', parentId: 'a', type: 'general', d: { cost: 100 }, due: '2026-12-28', done: true }),
    ]);
    expect(tree.roll('a')).toMatchObject({ cost: 1000, paid: 400, bal: 600, below: 0, total: 2, done: 1 });
    expect(tree.valueOf(tree.byId.get('a')!, 'due')).toBe('2026-12-31');
    // Without the right to see money, no amounts.
    expect(new Tree(tree.cards, false).roll('a').cost).toBe(0);
    expect(facts(tree.byId.get('b')!, tree, false)).toEqual(['Tembo', 'Use 31 Dec', 'K900']);
  });

  it('lays out an overnight program past midnight, with the serving team', () => {
    const tree = new Tree([
      card({ id: 'pr', title: 'Programme', role: 'programme' }),
      card({ id: 'p2', parentId: 'pr', order: 1, title: 'Prayer', type: 'program', time: '00:30', d: { mins: 30 } }),
      card({
        id: 'p1',
        parentId: 'pr',
        order: 2,
        title: 'Worship',
        type: 'program',
        time: '22:00',
        d: { end: '23:00' },
        whoOthers: ['Praise team'],
      }),
      card({ id: 'us', title: 'Ushers', whoOthers: ['Br. Phiri'] }),
      card({ id: 'u1', parentId: 'us', title: 'Joel', type: 'person', d: { duty: 'Main door' } }),
    ]);
    const p = program(tree);
    expect(p.items.map((i) => [i.title, i.time, i.mins, i.by])).toEqual([
      ['Worship', '22:00 – 23:00', 60, 'Praise team'],
      ['Prayer', '00:30 – 01:00', 30, ''],
    ]);
    expect(p.total).toBe(90);
    expect(p.teams).toEqual([{ title: 'Ushers', lead: 'Br. Phiri', members: [{ name: 'Joel', extra: 'Main door' }] }]);
    expect(addMinutes('23:45', 30)).toBe('00:15');
  });

  it('works out when an item starts and ends from the ones beside it', () => {
    const item = (id: string, order: number, time: string | null, d = {}) =>
      card({ id, order, title: id, type: 'program', time, d, whoOthers: ['Joe'], people: undefined });
    const cards = [
      item('welcome', 1, null),
      item('praise', 2, '19:30'),
      item('word', 3, '23:00', { mins: 60 }),
      item('pray', 4, null),
      item('break', 5, '01:30'),
      item('close', 6, '04:00'),
    ];
    const t = new Tree(cards, true, undefined, { start: '19:00', end: '05:00' });
    const times = (x: Tree) => cards.map((c) => Object.values(x.times(c)).join('-'));
    expect(times(t)).toEqual([
      '19:00-19:30',
      '19:30-23:00',
      '23:00-00:00',
      '00:00-01:30',
      '01:30-04:00',
      '04:00-05:00',
    ]);
    expect(blockers(cards[3]!, t)).toEqual(['Unconfirmed']);
    expect(program(t).items.map((i) => i.mins)).toEqual([30, 210, 60, 90, 150, 60]);
    // Nothing is guessed across an item whose start is not known; nor without the event's hours.
    const gap = [item('a', 1, '10:00'), item('b', 2, null), item('c', 3, '12:00')];
    const g = new Tree(gap);
    expect(gap.map((c) => g.times(c))).toEqual([
      { start: '10:00', end: '' },
      { start: '', end: '' },
      { start: '12:00', end: '' },
    ]);
  });

  it('gathers each person’s jobs into one question', () => {
    const cards = [
      card({
        id: 'open',
        title: 'Opening prayer',
        type: 'program',
        time: '19:00',
        d: { end: '19:15', standIn: 'Br. Zulu' },
        people: [
          { id: '1', personId: 'p-joe', name: 'Joe Mwale', confirmed: '' },
          { id: '2', personId: null, name: 'Sr. Mary Banda', confirmed: 'Yes' },
        ],
      }),
      card({ id: 'ush', order: 1, title: 'Ushers', whoOthers: ['Joe Mwale'], people: undefined }),
      card({
        id: 'u1',
        parentId: 'ush',
        title: 'Joe Mwale',
        type: 'person',
        d: { personId: 'p-joe', duty: 'Main door' },
      }),
      card({ id: 'tea', order: 2, title: 'Buy tea', type: 'purchase', whoOthers: ['Tea Lady'] }),
    ];
    const list = asks(new Tree(cards));
    // Tea Lady is not asked to be there, nor is a stand-in.
    expect(list.map((a) => [a.name, a.open, a.jobs.map((j) => j.text)])).toEqual([
      ['Joe Mwale', 2, ['Opening prayer, 19:00–19:15', 'Ushers', 'Ushers: Main door']],
      ['Sr. Mary Banda', 0, ['Opening prayer, 19:00–19:15, helping']],
    ]);
    expect(answerOf(cards[0]!, 'p-joe')).toBe('');
    expect(answerOf(cards[1]!, 'p-joe')).toBeNull();
    const text = askText(list[0]!, { title: 'Crossover', date: '2026-12-31', startTime: '19:00', location: 'Church' });
    expect(text).toContain('Hello Joe. You are down to help with Crossover on Thursday 31 December at 19:00 (Church):');
    expect(text).toContain('• Ushers: Main door');
  });

  it('writes a card back with its cost and people in step', () => {
    const c = card({ type: 'refreshments', d: { people: 40, perHead: 15, menu: '' }, whoOthers: ['Sr. Mumbi'] });
    expect(taskFields(c)).toMatchObject({
      type: 'refreshments',
      d: { people: 40, perHead: 15 },
      budget: 600,
      whoIds: [],
      whoOthers: ['Sr. Mumbi'],
      confirmed: false,
    });
  });

  it('treats a person card as that person: theirs to tick and confirm', () => {
    const usher = card({ type: 'person', title: 'Mary Chiyesu', d: { personId: 'p-mary', duty: 'Main door' } });
    expect(taskFields(usher)).toMatchObject({ whoIds: ['p-mary'], people: [] });
    // One chosen from the roll before the cards knew of person cards.
    expect(card({ type: 'person', title: 'Mary Chiyesu', whoIds: ['p-mary'] }).d.personId).toBe('p-mary');
  });

  it('names, guesses, transport and reminders', () => {
    expect(normName('Sr. Bwalya Mumbi')).toBe('bwalya mumbi');
    expect(normName('Bana Mumbi')).toBe('mumbi');
    expect(nameForms('Br. Joel Ngwira')).toEqual(['Br. Joel Ngwira', 'Joel Ngwira', 'Br. Ngwira', 'Joel']);
    expect(guessType('Hire genset')).toBe('hire');
    expect(guessType('Opening prayer')).toBe('program');
    expect(transportOf(card({ type: 'speaker', d: { needsT: true, transport: 200 } }))).toEqual({
      needed: true,
      amount: 200,
    });
    expect(waNumber('0977 123 456')).toBe('260977123456');
    const c = card({ title: 'Collect chairs' });
    expect(nudgeText(c, 'Crossover', { date: '2026-12-30', label: 'Due date' }, 'Br. Joel Ngwira')).toBe(
      'Hello Joel. Reminder: Collect chairs (Crossover), due date Wed 30 Dec.',
    );
  });

  it('says one honest thing about each card', () => {
    const today = '2026-12-22';
    const tree = new Tree([
      card({ id: 'adv', title: 'Advertise' }),
      card({
        id: 'radio',
        parentId: 'adv',
        type: 'advertising',
        d: { channel: 'Radio', goDate: '2026-12-21' },
        whoOthers: ['Tembo'],
      }),
      card({ id: 'night', title: 'On the night' }),
      card({ id: 'kids', parentId: 'night', title: 'Children' }),
      card({ id: 'snd', title: 'Sound', whoOthers: ['Phiri'] }),
      card({ id: 'mix', parentId: 'snd', title: 'Mixer' }),
      card({ id: 'bulbs', type: 'purchase', title: 'Bulbs ×10', due: '2026-12-24', whoOthers: ['Phiri'] }),
    ]);
    const say = (id: string, t = tree) => stateOf(t.byId.get(id)!, t, today).text;
    // A day late is Overdue, not Ready; its group's date, taken from it, is not a second reminder.
    expect(say('radio')).toBe('Overdue');
    expect(say('adv')).toBe('1 overdue');
    expect(liveDates(tree.byId.get('adv')!, tree)).toEqual([]);
    // Nobody on a job, nor on the card above it.
    expect(say('kids')).toBe('Needs someone');
    expect(say('night')).toBe('1 to sort out');
    expect(say('mix')).toBe('To do');
    expect(say('snd')).toBe('1 to do');
    // Two days off: said first, with how many things it still lacks.
    expect(say('bulbs')).toBe('Due in 2 days +2');
    expect(planState(tree, today)?.text).toBe('1 overdue');
    // Sent out: no longer late.
    const sent = new Tree([{ ...tree.byId.get('radio')!, d: { channel: 'Radio', goDate: '2026-12-21', sent: true } }]);
    expect(say('radio', sent)).toBe('Ready');
    const done = new Tree(tree.cards.map((c) => ({ ...c, done: true })));
    expect(say('adv', done)).toBe('All done');
  });

  it('groups what is missing into jobs, and reads a quantity from a name', () => {
    expect(
      ['No unit price', '1 of 2 confirmed', '1 declined', 'Needs a leader', 'No end time', 'No topic'].map(jobOf),
    ).toEqual(['price', 'confirm', 'declined', 'who', 'when', 'other']);
    expect(['Bulbs ×10', 'Fans x2', 'Chairs (x 50)', 'Water paint ×3'].map(qtyFromTitle)).toEqual([10, 2, 50, 3]);
    // Not a count, or not one count.
    expect(['Cables', 'Toilet: 2 bulbs', 'Paint 20 L', 'Pipe ×20mm', 'Bulbs ×2, fans ×3'].map(qtyFromTitle)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('asks the Treasury once for what is owed, and counts what it paid', () => {
    const cards = [
      card({ id: 'a', title: 'Sound', type: 'general' }),
      card({ id: 'b', parentId: 'a', type: 'hire', d: { hireAmt: 900 }, spent: 100 }),
      card({ id: 'c', parentId: 'a', type: 'general', d: { cost: 300 } }),
    ];
    const none = new Tree(cards);
    expect(none.unrequested('a')).toBe(1100);
    // K800 asked for the hire, K300 of it paid: the hire is covered; the rest is still to ask.
    const t = new Tree(cards, true, { requested: { b: 800 }, paidLine: { b: 300 } });
    expect(t.roll('b')).toMatchObject({ cost: 900, paid: 400, bal: 500 });
    expect(t.openRequest('b')).toBe(500);
    expect(t.unrequested('b')).toBe(0);
    expect(t.unrequested('a')).toBe(300);
    // A request on the parent covers the cards under it.
    const p = new Tree(cards, true, { requested: { a: 1100 }, paidLine: {} });
    expect(p.coveredBy('c')?.id).toBe('a');
    expect(p.unrequested('c')).toBe(0);
  });

  it('gives access card by card: a team lead, members as set, and people on their own cards', () => {
    const who = (personId: string, name: string) => ({
      id: personId,
      personId,
      name,
      confirmed: '',
      needsT: false,
      tAmt: null,
    });
    const cards = [
      card({
        id: 'sound',
        title: 'Sound',
        people: [who('p-lee', 'Lee')],
        team: { leadId: null, members: [{ personId: 'p-mo', name: 'Mo', see: 'all', edit: 'none', money: true }] },
      }),
      card({ id: 'mixer', parentId: 'sound', type: 'hire', d: { hireAmt: 900 }, people: [who('p-sam', 'Sam')] }),
      card({ id: 'cables', parentId: 'mixer', type: 'general', d: { cost: 50 } }),
      card({ id: 'food', title: 'Food', type: 'general', d: { cost: 300 } }),
    ];
    // The first person on the card leads its team: everything in the item, with money; nothing outside it.
    const lee = new Tree(cards).gated('p-lee');
    expect(lee.perm('cables')).toMatchObject({ see: true, edit: true, money: true, lead: true });
    expect(lee.perm('food').see).toBe(false);
    expect(lee.kids('')).toEqual(['sound']);
    expect(editIdsFor(new Tree(cards), 'cables')).toEqual(['p-lee']);
    // No team set up: the person responsible for a card, and for the cards it sits in.
    const mk = (id: string, parentId: string | null, ids: string[]) =>
      card({ id, title: id, type: 'general', parentId, people: ids.map((p) => who(p, p)) });
    const plain = new Tree([
      mk('order', null, ['p-bwalya', 'p-helper']),
      mk('song', 'order', []),
      mk('talk', 'order', ['p-zed']),
    ]);
    expect(editIdsFor(plain, 'order')).toEqual(['p-bwalya']);
    expect(editIdsFor(plain, 'song')).toEqual(['p-bwalya']);
    expect(editIdsFor(plain, 'talk')).toEqual(['p-zed', 'p-bwalya']);
    // A member set to see everything and its money, and change nothing.
    const mo = new Tree(cards).gated('p-mo');
    expect(mo.perm('mixer')).toMatchObject({ see: true, edit: false, money: true });
    expect(mo.roll('sound').cost).toBe(950);
    // Someone only named on a card: that card and those under it, no money; the way to it is shown by name.
    const sam = new Tree(cards).gated('p-sam');
    expect(sam.perm('sound').see).toBe(false);
    expect(sam.shown('sound')).toBe(true);
    expect(sam.perm('mixer')).toMatchObject({ see: true, edit: true, money: false });
    expect(sam.perm('cables')).toMatchObject({ see: true, edit: false });
    expect(sam.roll('sound').cost).toBe(0);
    expect(sam.blockers(sam.byId.get('sound')!)).toEqual([]);
  });
});

describe('moving a card', () => {
  const cards = [
    card({ id: 'a', title: 'Order of service', order: 10 }),
    card({ id: 'a1', title: 'Prayer', order: 10, parentId: 'a' }),
    card({ id: 'a2', title: 'Hall', order: 20, parentId: 'a', budget: 100 }),
    // Two that were given the same place.
    card({ id: 'b', title: 'Facebook', order: 20 }),
    card({ id: 'c', title: 'Sound', order: 20 }),
  ];
  const tree = new Tree(cards);
  const after = (id: string, parent: string | null, at: number) => {
    const ch = new Map(placeCard(tree, id, parent, at).map((x) => [x.id, x]));
    return new Tree(cards.map((c) => ({ ...c, ...ch.get(c.id) })));
  };
  it('goes up and down among the cards beside it', () => {
    expect(after('c', null, 1).kids('')).toEqual(['a', 'c', 'b']);
    expect(after('a', null, 1).kids('')).toEqual(['b', 'a', 'c']);
    // Only what changes is written.
    expect(placeCard(tree, 'a', null, 0).map((x) => x.id)).toEqual(['c']);
  });
  it('goes into another card with all it holds, and back out', () => {
    const t = after('a', 'c', Infinity);
    expect(t.walk()).toEqual(['b', 'c', 'a', 'a1', 'a2']);
    expect(after('a1', null, Infinity).kids('')).toEqual(['a', 'b', 'c', 'a1']);
  });
  it('never goes inside itself', () => {
    expect(placeCard(tree, 'a', 'a1', 0)).toEqual([]);
    expect(placeCard(tree, 'a', 'a', 0)).toEqual([]);
    expect(moveTargets(tree, 'a').map((x) => x.card.id)).toEqual(['b', 'c']);
  });
  it('stays with the card its money was asked for on', () => {
    const asked = new Tree(cards, true, { requested: { a: 100 }, paidLine: {} });
    expect(moveBlocked(asked, 'a2', 'c')).toContain('Order of service');
    expect(moveBlocked(asked, 'a2', 'a1')).toBe('');
    expect(moveBlocked(asked, 'a1', 'c')).toBe('');
  });

  it('warns when something is due within two days', () => {
    const tree = new Tree([
      card({ id: 'a', title: 'Flyers', due: '2026-12-24' }),
      card({ id: 'b', title: 'Chairs', due: '2026-12-22' }),
      card({ id: 'c', title: 'Tent', due: '2026-12-30' }),
    ]);
    const say = (id: string) => dueSoon(tree.byId.get(id)!, tree, '2026-12-22');
    expect(say('a')).toBe('Due in 2 days');
    expect(say('b')).toBe('Due today');
    expect(say('c')).toBe('');
    expect(stateOf(tree.byId.get('b')!, tree, '2026-12-22')).toEqual({ text: 'Due today +1', tone: 'warn' });
  });

  it('keeps a short list inside a card', () => {
    const c = card({ d: { list: '[x] Cables\n[ ] Bibles\n\n[ ] ' } });
    expect(listOf(c)).toEqual([
      { t: 'Cables', done: true },
      { t: 'Bibles', done: false },
    ]);
    expect(listText([...listOf(c), { t: ' Matches ', done: false }])).toBe('[x] Cables\n[ ] Bibles\n[ ] Matches');
    const tree = new Tree([c]);
    expect(facts(c, tree, true)).toContain('1/2 ticked');
  });

  it('shows a job that was declined or is stuck, and asks only its owner', () => {
    const sound = cardFrom(task({ id: 's', title: 'Sound', whoIds: ['p-joe'] }), false, () => 'Joe Mwale');
    // Most jobs are agreed face to face: the question is put only where it was asked for.
    expect(takeOf(sound, 'p-joe')).toBeNull();
    sound.d.askFirst = true;
    expect(takeOf(sound, 'p-joe')).toBe('');
    expect(takeOf(sound, 'p-ann')).toBeNull();
    expect(blockers(sound)).toEqual([]);
    sound.people[0]!.confirmed = 'No';
    expect(blockers(sound)).toEqual(['Declined']);
    expect(jobOf('Declined')).toBe('declined');
    sound.people[0]!.confirmed = 'Yes';
    sound.d.stuck = true;
    expect(blockers(sound)).toEqual(['Stuck']);
    expect(jobOf('Stuck')).toBe('stuck');
    // A programme item asks about being there, not about taking it on.
    expect(takeOf(card({ whoIds: ['p-joe'], d: { askFirst: true } }, true), 'p-joe')).toBeNull();
  });

  it('lists each person with jobs still to do, and writes one check-in message', () => {
    const name = (id: string) => (id === 'p-joe' ? 'Joe Mwale' : 'Ann Phiri');
    const tree = new Tree([
      cardFrom(task({ id: 'a', title: 'Sound', whoIds: ['p-joe'], due: '2026-12-20' }), false, name),
      cardFrom(task({ id: 'b', title: 'Flyers', whoIds: ['p-joe'], due: '2026-12-28' }), false, name),
      cardFrom(task({ id: 'c', title: 'Chairs', whoIds: ['p-ann'], done: true }), false, name),
    ]);
    const all = owners(tree, '2026-12-22');
    expect(all.map((o) => o.name)).toEqual(['Joe Mwale']);
    // A speaker card not yet given to anyone is nobody to ask.
    const guest = new Tree([card({ id: 'g', title: 'Guest speaker', type: 'speaker' })]);
    expect(owners(guest, '2026-12-22')).toEqual([]);
    expect(all[0]!.jobs.map((j) => [j.title, j.late])).toEqual([
      ['Sound', true],
      ['Flyers', false],
    ]);
    const text = checkText(all[0]!, { title: 'Overnight', date: '2026-12-31' });
    expect(text).toContain('Hello Joe. A quick check on your jobs for Overnight');
    expect(text).toContain('• Sound, was due');
    expect(text).toContain('Please reply “On track”, or “Stuck”');
  });

  it('copies a card for next time with nothing done, said or paid, and its dates moved', () => {
    const c = cardFrom(
      task({
        id: 'g',
        title: 'Generator',
        type: 'hire',
        done: true,
        spent: 400,
        due: '2026-12-20',
        requestId: 'REQ-1',
        whoIds: ['p-joe'],
        confirmed: true,
        d: { hireAmt: 800, useDay: '2026-12-31', took: 12, stuck: true, list: '[x] Fuel\n[ ] Oil' },
      }),
      false,
      () => 'Joe Mwale',
    );
    const n = freshCopy(c, 365);
    expect(n).toMatchObject({ done: false, paid: 0, requestId: null, due: '2027-12-20' });
    expect(n.d).toEqual({ hireAmt: 800, useDay: '2027-12-31', list: '[ ] Fuel\n[ ] Oil' });
    expect(n.people[0]).toMatchObject({ name: 'Joe Mwale', confirmed: '' });
    // What was learned is kept as written, marked as from last time.
    const r = freshCopy(card({ title: 'Review', done: true, d: { review: true, worked: 'The choir' } }), 365);
    expect(r.done).toBe(true);
    expect(r.d).toEqual({ review: true, worked: 'The choir', last: true });
  });

  it('counts the places still open on a card that asks for more people', () => {
    const c = cardFrom(task({ title: 'Cooking', whoIds: ['p-joe'], d: { need: 4 } }), false, () => 'Joe Mwale');
    expect(placesLeft(c)).toBe(3);
    expect(facts(c, new Tree([c]), true)).toContain('3 places open');
    expect(placesLeft({ ...c, done: true })).toBe(0);
    expect(placesLeft(card({ title: 'Chairs' }))).toBe(0);
    const text = wantedText(c, { title: 'Overnight', date: '2026-12-31' }, 3);
    expect(text).toContain('We need 3 more people for Cooking at Overnight');
    expect(text).toContain('tap “Take a place” under Help wanted');
  });
});

describe('links to an event or a card', () => {
  it('builds the address, and reads back only what looks like an id', async () => {
    const { cardLink, linkTarget, withLink } = await import('../../shared/cards');
    const url = cardLink('ev1', 't-2');
    expect(url).toBe('https://hmmi-activity-book.web.app/?tab=planner&plan=ev1&card=t-2');
    expect(linkTarget(new URL(url).search)).toEqual({ plan: 'ev1', card: 't-2' });
    expect(linkTarget(new URL(cardLink('ev1')).search)).toEqual({ plan: 'ev1', card: null });
    expect(withLink('Hello.', url).split('\n')).toEqual(['Hello.', `Open it in the app: ${url}`]);
    // Not a link to the Planner, or not an id: nothing is taken from it.
    expect(linkTarget('?tab=finance&plan=ev1')).toBeNull();
    expect(linkTarget('?tab=planner&plan=../x')).toBeNull();
    expect(linkTarget('?tab=planner&plan=ev1&card=a/b')).toEqual({ plan: 'ev1', card: null });
  });
});

describe('a programme typed as lines', () => {
  it('reads times, minutes and names the way they are written on paper', async () => {
    const { parseProgramme, typedTimes } = await import('../../shared/cards');
    const items = parseProgramme(
      [
        '1. 19:00 – 20:00 Opening remarks - Br. Phiri',
        '• Spiritual motivation & Games until 21:00',
        'First speaker to 22.55 by Elder Banda',
        'Praise & worship (15 min) - Ruth, Prudence and Mirriam',
        '',
        '11:30pm Special guest',
        'Main service & declaration of the new year - 00:50 - Apostle',
        '7pm to 8pm Intercession',
        '2nd speaker',
        '   -   ',
      ].join('\n'),
    );
    expect(items).toEqual([
      { title: 'Opening remarks', start: '19:00', end: '20:00', mins: 0, names: ['Br. Phiri'] },
      { title: 'Spiritual motivation & Games', start: '', end: '21:00', mins: 0, names: [] },
      { title: 'First speaker', start: '', end: '22:55', mins: 0, names: ['Elder Banda'] },
      { title: 'Praise & worship', start: '', end: '', mins: 15, names: ['Ruth', 'Prudence', 'Mirriam'] },
      { title: 'Special guest', start: '23:30', end: '', mins: 0, names: [] },
      { title: 'Main service & declaration of the new year', start: '', end: '00:50', mins: 0, names: ['Apostle'] },
      { title: 'Intercession', start: '19:00', end: '20:00', mins: 0, names: [] },
      { title: '2nd speaker', start: '', end: '', mins: 0, names: [] },
    ]);
    // Each starts where the one before ends; the first at the event's own start.
    const t = typedTimes(items.slice(1, 6), { start: '20:00', end: '05:00' });
    expect(t.map((x) => `${x.start}-${x.end}`)).toEqual([
      '20:00-21:00',
      '21:00-22:55',
      '22:55-23:10',
      // (When the guest ends is not said, so when the next begins cannot be told.)
      '23:30-',
      '-00:50',
    ]);
  });
});

describe('a thank-you that fits the person and the gathering', () => {
  it('tells a night of prayer and a day of work from a service', async () => {
    const { gatheringOf } = await import('../../shared/messages');
    expect(gatheringOf('Sabbath Service', { regular: true })).toBe('service');
    expect(gatheringOf('Overnight Prayer Programme')).toBe('overnight');
    expect(gatheringOf('Prayer', { startTime: '19:00', endTime: '05:00' })).toBe('overnight');
    expect(gatheringOf('Cleaning at church')).toBe('work');
    expect(gatheringOf('Brick Piling')).toBe('work');
    expect(gatheringOf('Youth day')).toBe('event');
  });
  it('welcomes a first visit, says who was missed, thanks for a job, and invites to the next meeting', async () => {
    const { thanks, thanksWhy } = await import('../../shared/messages');
    const base = { id: 'p1', name: 'Br. Joel Ngwira', visitor: false, firstTime: false, weeksAway: 0, job: '' };
    const ctx = {
      service: 'Sabbath Service',
      day: 'today',
      kind: 'service' as const,
      next: 'Midweek Service on Wednesday',
    };
    const usual = thanks(base, ctx);
    expect(usual).toMatch(/^Dear Joel, /);
    expect(usual).toContain('Sabbath Service today');
    expect(usual).toContain('Midweek Service on Wednesday');
    expect(usual).toMatch(/God bless you\. – HMMI$/);
    expect(thanksWhy(base)).toBe('');
    const first = { ...base, visitor: true, firstTime: true };
    expect(thanks(first, ctx)).toContain('for the first time');
    expect(thanksWhy(first)).toBe('First visit');
    const back = { ...base, weeksAway: 5, job: 'Sound desk' };
    expect(thanks(back, ctx)).toContain('we have missed you');
    expect(thanks(back, ctx)).toContain('serving: Sound desk');
    expect(thanksWhy(back)).toBe('Back after 5 weeks · Served: Sound desk');
    // A night of prayer is thanked as that; a day of work as that; the same person gets the same words each time.
    expect(thanks(base, { ...ctx, service: 'Overnight Prayer', kind: 'overnight', day: 'on Thursday' })).toContain(
      'through the night',
    );
    expect(thanks(base, { ...ctx, service: 'Cleaning at church', kind: 'work' })).toMatch(
      /time and strength|coming to help/,
    );
    expect(thanks(base, ctx)).toBe(usual);
    // With no meeting ahead it simply closes.
    expect(thanks(base, { ...ctx, next: '' })).not.toContain('look forward');
  });
});
