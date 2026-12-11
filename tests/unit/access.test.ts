import { describe, expect, it } from 'vitest';
import { parseAccessRequest, planAccessChange, type AccessRequest } from '../../functions/src/access';
import type { AccessClaims, Role } from '../../shared/roles';

const claims = (...roles: Role[]): AccessClaims => ({ roles, personId: 'p', familyId: null });
const req = (...roles: Role[]): AccessRequest => ({ email: 'a@b.c', personId: 'p2', familyId: null, roles });

describe('parseAccessRequest', () => {
  it('normalises the email and always includes member', () => {
    const r = parseAccessRequest({ email: ' Ann@Example.com ', personId: 'p-1', familyId: null, roles: ['usher'] });
    expect(r).toEqual({
      ok: true,
      request: { email: 'ann@example.com', personId: 'p-1', familyId: null, roles: ['member', 'usher'] },
    });
  });

  it('keeps an empty list empty, meaning remove access', () => {
    const r = parseAccessRequest({ email: 'a@b.c', personId: 'p-1', roles: [] });
    expect(r.ok && r.request.roles).toEqual([]);
  });

  it('rejects unknown roles, bad ids and bad emails', () => {
    expect(parseAccessRequest({ email: 'a@b.c', personId: 'p-1', roles: ['pope'] }).ok).toBe(false);
    expect(parseAccessRequest({ email: 'a@b.c', personId: '../x', roles: [] }).ok).toBe(false);
    expect(parseAccessRequest({ email: 'nope', personId: 'p-1', roles: [] }).ok).toBe(false);
    expect(parseAccessRequest(null).ok).toBe(false);
  });
});

describe('planAccessChange', () => {
  const target = (current: AccessClaims | null = null) => ({ uid: 'u-target', current });

  it('lets an Admin grant any role', () => {
    expect(planAccessChange({ uid: 'u-a', claims: claims('admin') }, target(), req('member', 'treasurer')).ok).toBe(
      true,
    );
  });

  it('stops an Admin removing their own Admin role', () => {
    const r = planAccessChange(
      { uid: 'u-a', claims: claims('admin') },
      { uid: 'u-a', current: claims('admin') },
      req('member'),
    );
    expect(r.ok).toBe(false);
  });

  it('lets an Elder grant usher and care', () => {
    expect(planAccessChange({ uid: 'u-e', claims: claims('elder') }, target(), req('member', 'usher', 'care')).ok).toBe(
      true,
    );
  });

  it('stops an Elder granting Treasurer, Elder or Admin', () => {
    for (const role of ['treasurer', 'elder', 'admin'] as const)
      expect(planAccessChange({ uid: 'u-e', claims: claims('elder') }, target(), req('member', role)).ok).toBe(false);
  });

  it('stops an Elder changing a Treasurer or their own account', () => {
    expect(
      planAccessChange({ uid: 'u-e', claims: claims('elder') }, target(claims('treasurer')), req('member')).ok,
    ).toBe(false);
    expect(
      planAccessChange(
        { uid: 'u-e', claims: claims('elder') },
        { uid: 'u-e', current: claims('elder') },
        req('member', 'usher'),
      ).ok,
    ).toBe(false);
  });

  it('refuses ushers, Treasurers and unlinked accounts', () => {
    for (const c of [claims('usher'), claims('treasurer'), null])
      expect(planAccessChange({ uid: 'u-x', claims: c }, target(), req('member')).ok).toBe(false);
  });
});
