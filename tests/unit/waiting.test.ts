import { describe, expect, it } from 'vitest';
import { careLines, expenseLines, newsLines } from '../../shared/waiting';
import type { ExpenseRequest } from '../../shared/expenses';
import type { CareRequest } from '../../shared/care';

const req = (id: string, status: ExpenseRequest['status'], extra: Partial<ExpenseRequest> = {}): ExpenseRequest => ({
  id,
  purpose: 'Paint',
  amount: 100,
  neededBy: null,
  department: null,
  fund: null,
  requestedBy: 'u-dan',
  requesterName: 'Dan',
  date: '2026-12-14',
  status,
  treasurerBy: null,
  treasurerName: null,
  treasurerNote: null,
  elderBy: null,
  elderName: null,
  elderNote: null,
  paidBy: null,
  paidName: null,
  paidDate: null,
  paidMethod: null,
  paidRef: null,
  ...extra,
});

describe('waiting for you', () => {
  it('counts expense requests each person can move on', () => {
    const all = [
      req('a', 'submitted'),
      req('b', 'submitted'),
      req('c', 'reviewed', { treasurerBy: 'u-tr' }),
      req('d', 'approved'),
    ];
    expect(expenseLines(all, 'u-tr', ['member', 'treasurer']).map((l) => l.text)).toEqual([
      '2 expense requests to recommend',
      '1 approved request to pay out',
    ]);
    expect(expenseLines(all, 'u-el', ['member', 'elder']).map((l) => l.text)).toEqual(['1 expense request to approve']);
    // Not your own request, and not the one you recommended.
    expect(expenseLines(all, 'u-dan', ['member', 'treasurer'])).toEqual([]);
    expect(expenseLines([req('c', 'reviewed', { treasurerBy: 'u-x' })], 'u-x', ['member', 'admin'])).toEqual([]);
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
    const mine = [req('a', 'approved'), req('b', 'rejected', { treasurerNote: 'No funds' }), req('c', 'submitted')];
    expect(newsLines(mine, { a: 'reviewed', b: 'submitted', c: 'submitted' }).map((n) => n.text)).toEqual([
      'Paint: approved · to pay',
      'Paint: rejected — “No funds”',
    ]);
    expect(newsLines(mine, {})).toEqual([]);
  });
});
