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

  it('tells whoever decides a request next, and the person who asked', () => {
    const r = { purpose: 'Paint', amount: 900, requestedBy: 'u-dan', requesterName: 'Dan' };
    expect(pushPlan('expense', 'R', { ...r, route: 'elders', status: 'submitted' })[0]).toMatchObject({
      roles: ['elder', 'admin'],
      body: 'Paint · K 900.00 · Dan',
      except: ['u-dan'],
    });
    // One Elder approved: the others hear again (not the one who approved).
    const more = pushPlan('expense', 'R', { ...r, route: 'elders', status: 'submitted', approverIds: ['u-el'] });
    expect(more[0]).toMatchObject({ step: 'submitted-1', except: ['u-dan', 'u-el'] });
    expect(pushPlan('expense', 'R', { ...r, route: 'treasurer', status: 'submitted' })[0]!.roles).toEqual([
      'treasurer',
      'admin',
    ]);
    const approved = pushPlan('expense', 'R', { ...r, status: 'approved', approverIds: ['u-el', 'u-el2'] });
    expect(approved.map((p) => p.step)).toEqual(['approved', 'approved-requester']);
    expect(approved[0]!.except).toEqual(['u-dan', 'u-el2']);
    expect(approved[1]).toMatchObject({ uids: ['u-dan'], title: '✓ Your request was approved' });
    expect(pushPlan('expense', 'R', { ...r, status: 'rejected', declineBy: 'u-el' })[0]).toMatchObject({
      title: '✗ Your request was declined',
    });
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

describe('money to confirm', () => {
  it('tells the Treasury, Elders and witnesses, never who gave, and not whoever recorded it', () => {
    const d = {
      kind: 'collection',
      service: 'Sabbath Service',
      amount: 174,
      giverName: 'Secret Giver',
      status: 'pending',
      createdBy: 'u-tess',
      witnessUids: ['u-wes'],
    };
    const [p] = pushPlan('money', 'C1', d);
    expect(p).toMatchObject({
      roles: ['treasurer', 'elder', 'admin'],
      uids: ['u-wes'],
      except: ['u-tess'],
      tab: 'expenses',
    });
    expect(p!.body).toBe('K 174.00 · Sabbath Service');
    expect(JSON.stringify(pushPlan('money', 'R1', { ...d, kind: 'receipt', fund: 'Tithe' }))).not.toContain('Secret');
    expect(pushPlan('money', 'C1', { ...d, status: 'approved' })).toEqual([]);
  });
});
