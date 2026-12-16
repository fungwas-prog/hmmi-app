import { describe, expect, it } from 'vitest';
import { checkLines, lineLabel, moneyTotal, visitPurpose } from '../../shared/visitBudget';

describe('a care visit’s budget', () => {
  it('adds the lines and names them', () => {
    const lines = [
      { kind: 'transport' as const, note: '', amount: 150 },
      { kind: 'funeral' as const, note: '', amount: 500 },
      { kind: 'other' as const, note: 'Food hamper', amount: 200.5 },
    ];
    expect(moneyTotal(lines)).toBe(850.5);
    expect(lineLabel(lines[2]!)).toBe('Food hamper');
    expect(visitPurpose('Grace Banda', lines)).toBe(
      'Care visit to Grace Banda: Transport K 150.00; Funeral contribution K 500.00; Food hamper K 200.50',
    );
  });
  it('wants an amount on each line, and what “Other” is for', () => {
    expect(checkLines([{ kind: 'transport', note: '', amount: 0 }])).toBe('Enter an amount for each line');
    expect(checkLines([{ kind: 'other', note: ' ', amount: 50 }])).toBe('Say what “Other” is for');
    expect(checkLines([{ kind: 'transport', note: '', amount: 50 }])).toBeNull();
  });
  it('keeps the purpose within 200 characters', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      kind: 'other' as const,
      note: `Item number ${i} for the family`,
      amount: 1000,
    }));
    expect(visitPurpose('A very long name indeed', many).length).toBeLessThanOrEqual(200);
  });
});
