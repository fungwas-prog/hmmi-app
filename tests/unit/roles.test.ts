import { describe, expect, it } from 'vitest';
import {
  claimsFrom,
  isCare,
  isElder,
  isTreasurer,
  isUsher,
  screensFor,
  sessionExpired,
  tabsFor,
} from '../../shared/roles';

describe('claimsFrom', () => {
  it('reads valid claims and drops unknown roles', () => {
    expect(claimsFrom({ roles: ['member', 'usher', 'pope'], personId: 'p1', familyId: 'f1' })).toEqual({
      roles: ['member', 'usher'],
      personId: 'p1',
      familyId: 'f1',
    });
  });

  it('treats a missing person, missing roles or only unknown roles as no access', () => {
    expect(claimsFrom({ roles: ['admin'] })).toBeNull();
    expect(claimsFrom({ personId: 'p1' })).toBeNull();
    expect(claimsFrom({ roles: ['pope'], personId: 'p1' })).toBeNull();
    expect(claimsFrom({ roles: 'admin', personId: 'p1' })).toBeNull();
  });
});

describe('capabilities', () => {
  it('gives Elders everything except finance', () => {
    expect(isUsher(['elder'])).toBe(true);
    expect(isCare(['elder'])).toBe(true);
    expect(isTreasurer(['elder'])).toBe(false);
  });

  it('gives Admins everything', () => {
    for (const check of [isUsher, isCare, isElder, isTreasurer]) expect(check(['admin'])).toBe(true);
  });

  it('keeps an usher out of care and finance', () => {
    expect(isCare(['member', 'usher'])).toBe(false);
    expect(isTreasurer(['member', 'usher'])).toBe(false);
  });
});

describe('sessionExpired', () => {
  const day = 86_400;
  const now = 1_800_000_000_000;
  const signedIn = (daysAgo: number) => now / 1000 - daysAgo * day;

  it('lasts 30 days for members and ushers', () => {
    expect(sessionExpired(['member', 'usher'], signedIn(29), now)).toBe(false);
    expect(sessionExpired(['member', 'usher'], signedIn(30), now)).toBe(true);
  });

  it('lasts 7 days for Treasurers and Admins', () => {
    expect(sessionExpired(['member', 'treasurer'], signedIn(6), now)).toBe(false);
    expect(sessionExpired(['member', 'treasurer'], signedIn(7), now)).toBe(true);
    expect(sessionExpired(['admin'], signedIn(8), now)).toBe(true);
  });
});

describe('tabsFor', () => {
  it('gives every role at most five tabs plus More', () => {
    for (const roles of [['member'], ['member', 'usher'], ['admin'], ['usher', 'care', 'treasurer']] as const) {
      const tabs = tabsFor(roles);
      expect(tabs.at(-1)).toBe('more');
      expect(tabs.length).toBeLessThanOrEqual(6);
      expect(tabs[0]).toBe('home');
    }
  });

  it('gives deacons Check-In, as in Version 55', () => {
    expect(tabsFor(['member', 'deacon'])).toContain('checkin');
  });

  it('keeps Check-In to the ushers and deacons, so an Elder checks nobody in by accident', () => {
    for (const roles of [
      ['member', 'elder'],
      ['member', 'elder', 'admin'],
    ] as const) {
      expect(screensFor(roles)).not.toContain('checkin');
      expect(tabsFor(roles)).toEqual(expect.arrayContaining(['register', 'people']));
    }
    expect(screensFor(['member', 'elder', 'usher'])).toContain('checkin');
  });

  it('gives the Treasury Finance but not People', () => {
    expect(tabsFor(['member', 'treasurer'])).toContain('finance');
    expect(tabsFor(['member', 'treasurer'])).not.toContain('people');
  });

  it('puts Check-In second for ushers, with People', () => {
    expect(tabsFor(['member', 'usher'])).toEqual(['home', 'checkin', 'register', 'people', 'more']);
  });

  it('shows a member the content tabs and Care, with Expenses under More (for plan budgets)', () => {
    expect(tabsFor(['member'])).toEqual(['home', 'hymns', 'bible', 'care', 'more']);
    expect(screensFor(['member'])).toContain('expenses');
    expect(screensFor(['member', 'usher']).filter((t) => t === 'expenses')).toHaveLength(1);
  });
});
