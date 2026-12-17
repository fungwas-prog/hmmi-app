import { describe, expect, it } from 'vitest';
import { FILTERS, expenseFunds, requestNumber, stepsFor, waitingFor, type ExpenseRequest } from '../../shared/expenses';

const req = (o: Partial<ExpenseRequest> = {}): ExpenseRequest => ({
  id: 'REQ-2026-AAAAA',
  purpose: 'Chairs',
  amount: 900,
  neededBy: null,
  department: null,
  fund: null,
  category: 'Other',
  requestedBy: 'u-deacon',
  requesterName: 'Dan Deacon',
  date: '2026-12-12',
  status: 'submitted',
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
  ...o,
});

describe('request steps', () => {
  it('needs the set number of Elders, each once; then the Treasury pays', () => {
    expect(stepsFor(req(), 'u-el', ['member', 'elder'])).toEqual(['approve', 'decline']);
    expect(stepsFor(req(), 'u-tr', ['member', 'treasurer'])).toEqual([]);
    const one = req({ approverIds: ['u-el'], approverNames: ['Eli'] });
    expect(stepsFor(one, 'u-el', ['member', 'elder'])).toEqual([]);
    expect(stepsFor(one, 'u-el2', ['member', 'elder'])).toEqual(['approve', 'decline']);
    expect(stepsFor(req({ status: 'approved' }), 'u-tr', ['member', 'treasurer'])).toEqual(['pay']);
    expect(stepsFor(req({ status: 'paid' }), 'u-tr', ['member', 'treasurer'])).toEqual([]);
  });

  it('sends a Treasurer’s request to another Treasurer; a small one waits only for the money', () => {
    const tr = req({ route: 'treasurer', need: 1, requestedBy: 'u-tr' });
    expect(stepsFor(tr, 'u-tr', ['member', 'treasurer'])).toEqual([]);
    expect(stepsFor(tr, 'u-tr2', ['member', 'treasurer'])).toEqual(['approve', 'decline']);
    expect(stepsFor(tr, 'u-el', ['member', 'elder'])).toEqual([]);
    const small = req({ route: 'direct', need: 0, amount: 300 });
    expect(stepsFor(small, 'u-tr', ['member', 'treasurer'])).toEqual(['send', 'decline']);
    expect(stepsFor(small, 'u-el', ['member', 'elder'])).toEqual(['send', 'decline']);
    expect(stepsFor(small, 'u-us', ['member', 'usher'])).toEqual([]);
  });

  it('never lets someone decide their own request', () => {
    const both = ['member', 'elder', 'treasurer'] as const;
    expect(stepsFor(req({ requestedBy: 'u-both' }), 'u-both', both)).toEqual([]);
  });

  it('says who it waits for, and filters', () => {
    expect(waitingFor(req())).toBe('Needs 2 Elders: 0 of 2 so far.');
    expect(waitingFor(req({ approverIds: ['u-el'] }))).toBe('Needs 2 Elders: 1 of 2 so far.');
    expect(waitingFor(req({ route: 'treasurer', need: 1 }))).toBe('Needs another Treasurer to approve it.');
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

describe('the church’s approval rules and the Treasury summary', () => {
  it('routes by amount, routine kind and who raises it, with the Admin’s rules', async () => {
    const { routeFor, routeText, rulesFrom, DEFAULT_RULES } = await import('../../shared/approvals');
    expect(routeFor(500, 'Other', false, DEFAULT_RULES)).toMatchObject({ route: 'direct', need: 0 });
    expect(routeFor(2000, 'Fuel', false, DEFAULT_RULES)).toMatchObject({ route: 'direct', need: 0 });
    expect(routeFor(501, 'Other', true, DEFAULT_RULES)).toMatchObject({ route: 'treasurer', need: 1 });
    expect(routeFor(501, 'Other', false, DEFAULT_RULES)).toMatchObject({ route: 'elders', need: 2 });
    expect(routeText(routeFor(501, 'Other', false, DEFAULT_RULES))).toBe('Needs approval from 2 Elders.');
    expect(routeText(routeFor(2000, 'Fuel', false, DEFAULT_RULES))).toBe(
      'Goes straight to the Treasury, because “Fuel” is a routine expense.',
    );
    const mine = rulesFrom({ threshold: 200, eldersNeeded: 1, routine: ['Water'] });
    expect(routeFor(300, 'Fuel', false, mine)).toMatchObject({ route: 'elders', need: 1 });
    expect(rulesFrom({ eldersNeeded: 0 }).eldersNeeded).toBe(1);
  });

  it('adds up what came in, what is promised, paid out, held, and free to approve', async () => {
    const { treasurySummary } = await import('../../shared/treasury');
    const s = treasurySummary(
      [
        { amount: 1000, date: '2026-12-05', status: 'approved', pledgeId: 'p1' },
        { amount: 300, date: '2026-12-06', status: 'approved', planId: 'roof' },
        { amount: 50, date: '2026-12-07', status: 'pending' },
        { amount: 70, date: '2026-12-07', status: 'rejected' },
        { amount: 999, date: '2026-11-01', status: 'approved' },
      ],
      [
        { amount: 200, status: 'paid', paidDate: '2026-12-08' },
        { amount: 400, status: 'approved', planId: 'roof' },
        { amount: 900, status: 'submitted' },
      ],
      [
        {
          id: 'p1',
          giverName: 'Ann',
          personId: null,
          familyId: null,
          fund: 'Building Fund',
          planId: null,
          amount: 2500,
          date: '2026-12-01',
          note: null,
          status: 'open',
        },
        {
          id: 'p2',
          giverName: 'Joe',
          personId: null,
          familyId: null,
          fund: 'Building Fund',
          planId: null,
          amount: 500,
          date: '2026-12-01',
          note: null,
          status: 'closed',
        },
      ],
      { openingBalance: 100, openingDate: '2026-12-01' },
    );
    expect(s).toMatchObject({
      received: 1300,
      promised: 1500,
      paidOut: 200,
      cash: 1200,
      held: 400,
      free: 800,
      unconfirmed: 50,
    });
    expect(s.projects.roof).toEqual({ received: 300, paid: 0, held: 400 });
  });
});
