import { describe, expect, it } from 'vitest';
import { FILTERS, expenseFunds, requestNumber, stepsFor, waitingFor, type ExpenseRequest } from '../../shared/expenses';

const req = (o: Partial<ExpenseRequest> = {}): ExpenseRequest => ({
  id: 'REQ-2026-AAAAA',
  purpose: 'Chairs',
  amount: 500,
  neededBy: null,
  department: null,
  fund: null,
  requestedBy: 'u-deacon',
  requesterName: 'Dan Deacon',
  date: '2026-12-12',
  status: 'submitted',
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
  ...o,
});

describe('expense request steps', () => {
  it('goes Treasurer, then an Elder, then the Treasurer pays', () => {
    expect(stepsFor(req(), 'u-tr', ['member', 'treasurer'])).toEqual(['recommend', 'reject-treasurer']);
    expect(stepsFor(req(), 'u-el', ['member', 'elder'])).toEqual([]);
    const reviewed = req({ status: 'reviewed', treasurerBy: 'u-tr' });
    expect(stepsFor(reviewed, 'u-el', ['member', 'elder'])).toEqual(['approve', 'reject-elder']);
    expect(stepsFor(reviewed, 'u-tr', ['member', 'treasurer'])).toEqual([]);
    expect(stepsFor(req({ status: 'approved' }), 'u-tr', ['member', 'treasurer'])).toEqual(['pay']);
    expect(stepsFor(req({ status: 'paid' }), 'u-tr', ['member', 'treasurer'])).toEqual([]);
  });

  it('never lets someone review their own request, or recommend and approve the same one', () => {
    expect(stepsFor(req({ requestedBy: 'u-tr' }), 'u-tr', ['member', 'treasurer'])).toEqual([]);
    const both = ['member', 'elder', 'treasurer'] as const;
    expect(stepsFor(req({ status: 'reviewed', treasurerBy: 'u-both' }), 'u-both', both)).toEqual([]);
    expect(stepsFor(req({ status: 'reviewed', treasurerBy: 'u-tr' }), 'u-both', both)).toEqual([
      'approve',
      'reject-elder',
    ]);
  });

  it('says who it waits for, and filters as Version 55 does', () => {
    expect(waitingFor(req())).toBe('the Treasurer');
    expect(waitingFor(req({ status: 'paid' }))).toBeNull();
    expect(FILTERS.open(req({ status: 'approved' }))).toBe(true);
    expect(FILTERS.open(req({ status: 'paid' }))).toBe(false);
  });

  it('numbers requests on the phone and lists expense categories', () => {
    expect(requestNumber('2026-12-12')).toMatch(/^REQ-2026-[2-9A-HJ-NP-Z]{5}$/);
    expect(
      expenseFunds([
        { name: 'Rent', type: 'Expense', active: true },
        { name: 'Tithes', type: 'Income', active: true },
      ]),
    ).toEqual(['Rent']);
  });
});
