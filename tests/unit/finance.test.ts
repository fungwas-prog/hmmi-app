import { describe, expect, it } from 'vitest';
import {
  entryNumber,
  givingByGiver,
  incomeFunds,
  kwacha,
  parseAmount,
  receiptText,
  summarize,
  DEFAULT_FUNDS,
  type Entry,
  confirmsAs,
  twinsOf,
} from '../../shared/finance';
import type { Role } from '../../shared/roles';

const entry = (o: Partial<Entry>): Entry => ({
  id: 'R2026-AAAAA',
  kind: 'receipt',
  date: '2026-03-07',
  fund: 'Tithes',
  amount: 100,
  method: 'Cash',
  reference: null,
  service: null,
  note: null,
  personId: null,
  giverName: null,
  familyId: null,
  asFamily: false,
  countedBy: null,
  verifiedBy: null,
  status: 'pending',
  createdBy: 'u1',
  reviewedBy: null,
  reviewNote: null,
  ...o,
});

describe('money', () => {
  it('shows and reads kwacha', () => {
    expect(kwacha(1234.5)).toBe('K 1,234.50');
    expect(parseAmount('1,200.50')).toBe(1200.5);
    expect(parseAmount('K 50')).toBe(50);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('12.345')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  it('numbers entries on the phone with the year and no look-alike letters', () => {
    const n = entryNumber('receipt', '2026-03-07');
    expect(n).toMatch(/^R2026-[2-9A-HJ-NP-Z]{5}$/);
    expect(entryNumber('collection', '2027-01-02', () => 0)).toBe('C2027-22222');
  });

  it('offers active income funds, without the opening balance', () => {
    const f = incomeFunds([
      ...DEFAULT_FUNDS,
      { name: 'Opening Balance', type: 'Income', active: true },
      { name: 'Rent', type: 'Expense', active: true },
    ]);
    expect(f).toContain('Tithes');
    expect(f).not.toContain('Opening Balance');
    expect(f).not.toContain('Rent');
  });
});

describe('totals', () => {
  const week = [
    entry({ amount: 200 }),
    entry({ fund: 'General Offering', amount: 50, status: 'approved' }),
    entry({ kind: 'collection', fund: 'General Offering', amount: 340.5 }),
    entry({ amount: 999, status: 'rejected' }),
  ];

  it('adds up a week, leaving out voided entries', () => {
    const s = summarize(week);
    expect(s.income).toBe(590.5);
    expect(s.tithes).toBe(200);
    expect(s.waiting).toBe(2);
    expect(s.byFund).toEqual([
      { fund: 'General Offering', receipts: 50, collections: 340.5 },
      { fund: 'Tithes', receipts: 200, collections: 0 },
    ]);
  });

  it('counts a family that gives together once, and visitors by name', () => {
    const rows = givingByGiver(
      [
        entry({ personId: 'p1', amount: 100 }),
        entry({ personId: 'p1', fund: 'Thanksgiving', amount: 20 }),
        entry({ personId: 'p2', asFamily: true, familyId: 'f1', amount: 300 }),
        entry({ personId: 'p3', asFamily: true, familyId: 'f1', amount: 10 }),
        entry({ giverName: 'Visitor One', amount: 5 }),
        entry({ kind: 'collection', amount: 1000 }),
      ],
      { person: (id) => ({ p1: 'Ann Banda' })[id], family: (id) => ({ f1: 'Phiri family' })[id] },
    );
    expect(rows.map((r) => [r.name, r.tithes, r.other, r.receipts])).toEqual([
      ['Phiri family', 310, 0, 2],
      ['Ann Banda', 100, 20, 2],
      ['Visitor One', 5, 0, 1],
    ]);
  });

  it('words a receipt for WhatsApp', () => {
    expect(receiptText(entry({ amount: 50, reference: 'MM123', method: 'Mobile Money' }), 'Ann Banda')).toBe(
      'HMMI receipt R2026-AAAAA: received K 50.00 (Tithes) from Ann Banda on 7 Mar 2026 by Mobile Money, ref MM123. Thank you. God bless you.',
    );
  });
});

describe('confirming money received', () => {
  const e = { kind: 'collection', createdBy: 'u1', countedById: 'p-wes', verifiedById: null };
  const me = (roles: Role[], personId = 'p-x', uid = 'u9') => ({ uid, personId, roles });
  it('is for a second Treasurer, an Elder or a witness, never whoever recorded it', () => {
    expect(confirmsAs(e, me(['member', 'treasurer']))).toBe('treasurer');
    expect(confirmsAs(e, me(['elder']))).toBe('elder');
    expect(confirmsAs(e, me(['member'], 'p-wes'))).toBe('witness');
    expect(confirmsAs(e, me(['member', 'usher']))).toBeNull();
    expect(confirmsAs({ ...e, kind: 'receipt' }, me(['member'], 'p-wes'))).toBeNull();
    expect(confirmsAs(e, me(['admin'], 'p-x', 'u1'))).toBeNull();
    // The same person on another account.
    expect(confirmsAs(e, me(['elder'], 'p-rec'), 'p-rec')).toBeNull();
  });
  it('points out entries that look the same', () => {
    const a = {
      id: 'a',
      kind: 'collection',
      date: '2026-12-19',
      fund: 'General Offering',
      amount: 174,
      status: 'pending',
    };
    const all = [a, { ...a, id: 'b' }, { ...a, id: 'c', status: 'rejected' }, { ...a, id: 'd', amount: 175 }];
    expect(twinsOf(a, all)).toEqual(['b']);
    expect(twinsOf(a, [a, { ...a, id: 'e', service: 'Youth' }])).toEqual([]);
  });
});
