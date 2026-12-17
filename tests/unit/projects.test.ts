import { describe, expect, it } from 'vitest';
import {
  allocationFor,
  allocationStatus,
  checkRequest,
  fundingTotals,
  spendingTotals,
  totalsFrom,
} from '../../shared/projects';

describe('Treasury-funded projects', () => {
  it('a project learns only the date, fund, amount, kind and status of a gift', () => {
    const a = allocationFor({
      kind: 'receipt',
      date: '2027-01-03',
      fund: 'Building Fund',
      amount: 250.005,
      status: 'approved',
      personId: 'p-ann',
      giverName: 'Ann Phiri',
      note: 'For the roof',
      reference: 'MM123',
    });
    expect(a).toEqual({
      date: '2027-01-03',
      fund: 'Building Fund',
      amount: 250.01,
      kind: 'receipt',
      status: 'confirmed',
    });
    expect(Object.keys(a).sort()).toEqual(['amount', 'date', 'fund', 'kind', 'status']);
    expect(allocationStatus('pending')).toBe('pending');
    expect(allocationStatus('rejected')).toBe('voided');
  });

  it('adds up gifts confirmed and waiting, leaving voided ones out', () => {
    expect(
      fundingTotals([
        { amount: 100, status: 'approved' },
        { amount: 50.5, status: 'pending' },
        { amount: 999, status: 'rejected' },
        { amount: 20.25, status: 'approved' },
      ]),
    ).toEqual({ confirmed: 120.25, pending: 50.5, gifts: 3 });
  });

  it('adds up what was asked per budget line and what was paid', () => {
    expect(
      spendingTotals([
        { budgetLineId: 'l1', amount: 100, status: 'submitted' },
        { budgetLineId: 'l1', amount: 40, status: 'paid' },
        { budgetLineId: 'l2', amount: 70, status: 'rejected' },
        { budgetLineId: 'l2', amount: 30, status: 'approved' },
        { amount: 10, status: 'paid' },
      ]),
    ).toEqual({ requested: { l1: 140, l2: 30 }, paid: 50, paidLine: { l1: 40 } });
  });

  it('checks a request against its line and the funds confirmed', () => {
    const totals = totalsFrom({ project: true, confirmed: 500, requested: { l1: 300, l2: 100 } });
    // A new request of 250 on a line of 500 with 300 asked already.
    expect(checkRequest(250, { id: 'l1', amount: 500 }, totals, false)).toEqual({
      already: 300,
      overLine: true,
      overFunds: true,
    });
    // The same request once it is counted in the totals.
    const after = totalsFrom({ project: true, confirmed: 1000, requested: { l1: 550, l2: 100 } });
    expect(checkRequest(250, { id: 'l1', amount: 600 }, after, true)).toEqual({
      already: 300,
      overLine: false,
      overFunds: false,
    });
    // An event has no gifts to go past.
    expect(checkRequest(50, { id: 'l1', amount: 100 }, totalsFrom({}), false).overFunds).toBe(false);
  });
});
