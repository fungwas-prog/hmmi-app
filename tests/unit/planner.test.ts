import { describe, expect, it } from 'vitest';
import { isActivePlan, rightsFor, seesPart, type PlanDoc } from '../../shared/planner';

const plan = (extra: Partial<PlanDoc> = {}): PlanDoc => ({
  id: 'p1',
  kind: 'event',
  fund: null,
  open: false,
  show: { programme: 'everyone', tasks: 'team', budget: 'team' },
  members: {
    'p-lead': { name: 'Lee', role: 'Project lead', rights: ['lead'] },
    'p-mod': { name: 'Mo', role: 'Moderator', rights: ['programme'] },
    'p-ush': { name: 'Una', role: 'Team member', rights: [] },
  },
  title: 'Crossover night',
  date: '2026-12-31',
  startTime: null,
  endTime: null,
  location: null,
  description: null,
  team: null,
  status: 'planning',
  ...extra,
});

describe('a plan’s team', () => {
  it('gives each person the rights of their role; the lead and Elders everything', () => {
    expect([...rightsFor(plan(), 'p-mod', false)]).toEqual(['programme']);
    expect(rightsFor(plan(), 'p-ush', false).size).toBe(0);
    expect(rightsFor(plan(), 'p-lead', false).has('team')).toBe(true);
    expect(rightsFor(plan(), 'p-nobody', true).has('tasks')).toBe(true);
  });

  it('shows a plan to its team and the Elders, and to the church only what is opened', () => {
    expect(seesPart(plan(), 'tasks', 'p-ush', false)).toBe(true);
    expect(seesPart(plan(), 'tasks', 'p-zed', false)).toBe(false);
    expect(seesPart(plan(), 'tasks', 'p-zed', true)).toBe(true);
    const open = plan({ open: true, show: { programme: 'everyone', tasks: 'everyone', budget: 'team' } });
    expect(seesPart(open, 'tasks', 'p-zed', false)).toBe(true);
    expect(seesPart(open, 'budget', 'p-zed', false)).toBe(false);
  });

  it('keeps an event current until its day has passed, and a project until it is done', () => {
    expect(isActivePlan(plan(), '2026-12-31')).toBe(true);
    expect(isActivePlan(plan(), '2027-01-01')).toBe(false);
    // An overnight is still on the morning after.
    expect(isActivePlan(plan({ startTime: '19:00', endTime: '05:00' }), '2027-01-01')).toBe(true);
    expect(isActivePlan(plan({ startTime: '19:00', endTime: '05:00' }), '2027-01-02')).toBe(false);
    expect(isActivePlan(plan({ kind: 'project', date: '' }), '2030-01-01')).toBe(true);
    expect(isActivePlan(plan({ kind: 'project', status: 'done' }), '2026-01-01')).toBe(false);
  });
});
