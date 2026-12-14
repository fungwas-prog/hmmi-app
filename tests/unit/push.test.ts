import { describe, expect, it } from 'vitest';
import { pushPlan } from '../../shared/push';

describe('who hears about what', () => {
  it('tells everyone of a published announcement, except the Elder who posted it', () => {
    const [p] = pushPlan('announcement', 'a1', {
      status: 'published',
      title: 'Youth camp',
      body: 'Sign up',
      updatedBy: 'u-el',
    });
    expect(p).toMatchObject({ everyone: true, title: '📢 Youth camp', except: ['u-el'], tab: 'home' });
    expect(pushPlan('announcement', 'a1', { status: 'draft' })).toEqual([]);
  });

  it('tells whoever acts next on an expense request, and the person who asked', () => {
    const r = {
      purpose: 'Paint',
      amount: 450,
      requestedBy: 'u-dan',
      requesterName: 'Dan',
      treasurerBy: 'u-tr',
      elderBy: 'u-el',
    };
    expect(pushPlan('expense', 'R', { ...r, status: 'submitted' })[0]).toMatchObject({
      roles: ['treasurer', 'admin'],
      body: 'Paint · K 450.00 · Dan',
      except: ['u-dan'],
    });
    const reviewed = pushPlan('expense', 'R', { ...r, status: 'reviewed' });
    expect(reviewed.map((p) => p.step)).toEqual(['reviewed', 'reviewed-requester']);
    expect(reviewed[0]!.except).toEqual(['u-dan', 'u-tr']);
    expect(reviewed[1]).toMatchObject({ uids: ['u-dan'], title: '✓ Your request was recommended' });
    expect(pushPlan('expense', 'R', { ...r, status: 'paid', paidBy: 'u-tr' })).toHaveLength(1);
  });

  it('sends care requests to the team that handles them; confidential prayer to Elders only', () => {
    expect(
      pushPlan('care', 'c', { kind: 'help', name: 'Ann', body: 'Transport', by: 'u-ann', private: false })[0],
    ).toMatchObject({
      roles: ['elder', 'admin', 'care', 'deacon'],
      body: 'Ann: Transport',
    });
    const secret = pushPlan('care', 'c', { kind: 'prayer', body: 'Private matter', by: 'u-ann', private: true })[0]!;
    expect(secret.roles).toEqual(['elder', 'admin']);
    expect(secret.body).not.toContain('Private matter');
    expect(pushPlan('care', 'c', { kind: 'visit', status: 'done' })).toEqual([]);
  });
});
