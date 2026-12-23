import { describe, expect, it } from 'vitest';
import {
  careLines,
  expenseLines,
  morningNotice,
  newsLines,
  plannerLines,
  visitLines,
  type PlannedVisit,
} from '../../shared/waiting';
import type { ExpenseRequest } from '../../shared/expenses';
import type { CareRequest } from '../../shared/care';

const req = (id: string, status: ExpenseRequest['status'], extra: Partial<ExpenseRequest> = {}): ExpenseRequest => ({
  id,
  purpose: 'Paint',
  amount: 900,
  neededBy: null,
  department: null,
  fund: null,
  category: 'Other',
  requestedBy: 'u-dan',
  requesterName: 'Dan',
  date: '2026-12-14',
  status,
  route: 'elders',
  need: 2,
  approverIds: [],
  approverNames: [],
  declineName: null,
  declineNote: null,
  paidBy: null,
  paidName: null,
  paidDate: null,
  paidMethod: null,
  paidRef: null,
  ...extra,
});

describe('waiting for you', () => {
  it('counts requests each person can move on', () => {
    const all = [
      req('a', 'submitted'),
      req('b', 'submitted', { approverIds: ['u-el'] }),
      req('c', 'submitted', { route: 'direct', need: 0 }),
      req('d', 'approved'),
    ];
    expect(expenseLines(all, 'u-tr', ['member', 'treasurer']).map((l) => l.text)).toEqual([
      '1 request to send to the Treasury once the money is in',
      '1 approved request to pay out',
    ]);
    // The Elder who approved b already has only a and c left (c: send on).
    expect(expenseLines(all, 'u-el', ['member', 'elder']).map((l) => l.text)).toEqual([
      '1 request to approve',
      '1 request to send to the Treasury once the money is in',
    ]);
    // Not your own request.
    expect(expenseLines(all, 'u-dan', ['member', 'treasurer'])).toEqual([]);
  });

  it('counts open care requests for the team', () => {
    const care = (kind: CareRequest['kind'], status: CareRequest['status'], by = 'u-ann') =>
      ({ id: kind + status, kind, status, by }) as CareRequest;
    const list = [
      care('help', 'open'),
      care('help', 'open'),
      care('visit', 'open'),
      care('visit', 'done'),
      care('prayer', 'open', 'u-dea'),
    ];
    expect(careLines(list, 'u-dea', ['member', 'deacon']).map((l) => l.text)).toEqual(['2 requests for help waiting']);
    expect(careLines(list, 'u-care', ['member', 'care']).map((l) => l.text)).toEqual([
      '1 prayer request waiting',
      '2 requests for help waiting',
      '1 visit to make waiting',
    ]);
    expect(careLines(list, 'u-ann', ['member'])).toEqual([]);
  });

  it('tells you when your own request moves on', () => {
    const mine = [req('a', 'approved'), req('b', 'rejected', { declineNote: 'No funds' }), req('c', 'submitted')];
    expect(newsLines(mine, { a: 'submitted', b: 'submitted', c: 'submitted' }).map((n) => n.text)).toEqual([
      'Paint: approved, waiting to be paid',
      'Paint: declined — “No funds”',
    ]);
    expect(newsLines(mine, {})).toEqual([]);
  });
});

describe('visit reminders', () => {
  it('reminds the team of visits today and tomorrow, past ones to record, and follow-ups', () => {
    const v = (id: string, date: string, extra: Partial<PlannedVisit> = {}): PlannedVisit => ({
      id,
      name: 'Ann Banda',
      how: 'home',
      date,
      time: null,
      who: 'Mirriam, Joseph',
      status: 'planned',
      followUp: null,
      ...extra,
    });
    const lines = visitLines(
      [
        v('a', '2026-12-15', { time: '15:00', name: 'Joe Mwale', how: 'phone' }),
        v('b', '2026-12-14', { time: '17:00' }),
        v('c', '2026-12-20'),
        v('d', '2026-12-10'),
        v('e', '2026-12-01', { status: 'done', followUp: '2026-12-14' }),
        v('f', '2026-12-14', { status: 'cancelled' }),
      ],
      '2026-12-14',
      '2026-12-15',
      'Mirriam Mukumbi',
    ).map((l) => `${l.icon} ${l.text}`);
    expect(lines).toEqual([
      'home Ann Banda — today at 17:00 · Mirriam, Joseph (you)',
      'call Joe Mwale — tomorrow at 15:00 · Mirriam, Joseph (you)',
      'alarm 1 past visit to record how it went',
      'repeat 1 follow-up due',
    ]);
    expect(visitLines([v('a', '2026-12-14')], '2026-12-14', '2026-12-15', 'Ann')[0]!.text).not.toContain('(you)');
  });
});

describe('planner jobs on Home', () => {
  const job = (title: string, x = {}) => ({ title, plan: 'Crossover', ask: false, late: '', next: '', ...x });
  it('asks, then says what is overdue or soon', () => {
    const lines = plannerLines(
      [
        job('Tea', { late: '2026-12-20' }),
        job('Prayer', { ask: true, next: '2026-12-31' }),
        job('Ushers', { ask: true, next: '2026-12-31' }),
        job('Chairs', { next: '2026-12-28' }),
        job('Clean-up', { next: '2027-01-30' }),
      ],
      '2026-12-22',
    );
    expect(lines.map((l) => l.text)).toEqual([
      'Tea (Crossover): overdue',
      '2 planner jobs to answer: will you be there?',
      'Chairs (Crossover): in the next 7 days',
    ]);
    expect(plannerLines([], '2026-12-22')).toEqual([]);
    // On a Monday, the jobs further off are asked after too.
    expect(plannerLines([job('Clean-up', { next: '2027-01-30' })], '2026-12-21').map((l) => l.text)).toEqual([
      'Clean-up (Crossover): still on track? If not, tap “I’m stuck”',
    ]);
    expect(plannerLines([job('Clean-up', { next: '2027-01-30' })], '2026-12-22')).toEqual([]);
    expect(morningNotice(lines)).toMatchObject({ title: 'Good morning: 3 waiting for you', tab: 'home' });
    expect(morningNotice([...lines, ...lines])!.body).toMatch(/and 2 more$/);
    expect(morningNotice([])).toBeNull();
  });
});
