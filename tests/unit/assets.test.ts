import { describe, expect, it } from 'vitest';
import { ASSET_FILTERS, assetNumber, needsAttention, summary, type Asset } from '../../shared/assets';

const a = (o: Partial<Asset>): Asset => ({
  id: 'x',
  no: 'AST-1',
  name: 'Chairs',
  category: 'Furniture',
  location: null,
  qty: 1,
  condition: 'Good',
  value: 0,
  acquired: null,
  notes: null,
  planAction: null,
  planCost: 0,
  planNeededBy: null,
  planNote: null,
  planStatus: null,
  requestId: null,
  ...o,
});

describe('asset register', () => {
  it('adds up value, items needing attention and planned spending; disposed items do not count', () => {
    const list = [
      a({ qty: 125, value: 150 }),
      a({ condition: 'Needs repair', value: 4000, planStatus: 'planned', planCost: 450 }),
      a({ condition: 'Missing', value: 300 }),
      a({ condition: 'Disposed', value: 999 }),
    ];
    expect(summary(list)).toEqual({ items: 3, value: 23050, attention: 2, planned: 450 });
    expect(list.filter(ASSET_FILTERS.disposed)).toHaveLength(1);
    expect(needsAttention(a({ condition: 'Damaged' }))).toBe(true);
    expect(assetNumber()).toMatch(/^AST-[2-9A-HJ-NP-Z]{5}$/);
  });
});
