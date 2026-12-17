import { describe, expect, it } from 'vitest';
import { careLines, expenseLines, newsLines, visitLines, type PlannedVisit } from '../../shared/waiting';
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
      'Paint: approved · to pay',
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

describe('planner approval lines on Home', () => {
  it('shows priced plan items waiting for Elders and hides them from non-Elders', async () => {
    const { planLines } = await import('../../shared/waiting');
    const plans = [
      {
        id: 'p1',
        title: 'Overnight Prayer',
        status: 'planning',
        summary: {
          pct: 50,
          done: 2,
          total: 4,
          est: 4200,
          approved: 0,
          spent: 0,
          overdueCount: 0,
          needQuoteCount: 0,
          waitingApprovalCount: 3,
          waitingApprovalAmount: 4200,
          health: 'attention' as const,
        },
      },
      {
        id: 'p2',
        title: 'Old Event',
        status: 'done',
        summary: {
          pct: 100,
          done: 2,
          total: 2,
          est: 100,
          approved: 0,
          spent: 0,
          overdueCount: 0,
          needQuoteCount: 0,
          waitingApprovalCount: 1,
          waitingApprovalAmount: 100,
          health: 'attention' as const,
        },
      },
    ];
    expect(planLines(plans, ['elder']).map((l) => [l.tab, l.text])).toEqual([
      ['planner', '3 priced items (K 4,200.00) in Overnight Prayer to approve'],
    ]);
    expect(planLines(plans, ['member'])).toEqual([]);
  });
});
