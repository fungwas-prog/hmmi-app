import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript script without type declarations
import { inSabbathFreeze } from '../../scripts/sabbath-freeze.mjs';

// 11 December 2026 is a Friday.
const at = (iso: string) => new Date(iso);

describe('Sabbath freeze', () => {
  it('starts at 18:00 on Friday, local time', () => {
    expect(inSabbathFreeze(at('2026-12-11T17:59:00Z'), 'UTC')).toBe(false);
    expect(inSabbathFreeze(at('2026-12-11T18:00:00Z'), 'UTC')).toBe(true);
  });

  it('ends at 21:00 on Saturday, local time', () => {
    expect(inSabbathFreeze(at('2026-12-12T20:59:00Z'), 'UTC')).toBe(true);
    expect(inSabbathFreeze(at('2026-12-12T21:00:00Z'), 'UTC')).toBe(false);
  });

  it('uses the church time zone, not the build server’s', () => {
    // 16:30 UTC on Friday is 18:30 in UTC+2.
    expect(inSabbathFreeze(at('2026-12-11T16:30:00Z'), 'Africa/Johannesburg')).toBe(true);
    expect(inSabbathFreeze(at('2026-12-11T16:30:00Z'), 'UTC')).toBe(false);
  });

  it('does not freeze on other days', () => {
    expect(inSabbathFreeze(at('2026-12-13T12:00:00Z'), 'UTC')).toBe(false);
    expect(inSabbathFreeze(at('2026-12-10T19:00:00Z'), 'UTC')).toBe(false);
  });
});
