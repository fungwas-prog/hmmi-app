import { describe, expect, it } from 'vitest';
import { mergeTargets } from '../../shared/people';

describe('merged records', () => {
  it('sends a duplicate’s attendance to the record it joined, following a chain', () => {
    const m = mergeTargets(
      new Map([
        ['MEM-0119', 'MEM-0107'],
        ['a', 'b'],
        ['b', 'c'],
      ]),
    );
    expect(m.get('MEM-0119')).toBe('MEM-0107');
    expect(m.get('a')).toBe('c');
    expect(m.get('b')).toBe('c');
  });
  it('stops on a loop', () => {
    const m = mergeTargets(
      new Map([
        ['x', 'y'],
        ['y', 'x'],
      ]),
    );
    expect(m.get('x')).toBe('x');
  });
});
