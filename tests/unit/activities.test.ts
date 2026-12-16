import { describe, expect, it } from 'vitest';
import { activitiesFor, activityLabel, activitySlug, overnight, type Activity } from '../../shared/activities';

const act = (x: Partial<Activity>): Activity => ({
  id: 'a',
  name: 'Brick piling',
  slug: 'brick-piling',
  date: '2026-12-13',
  startTime: null,
  endTime: null,
  planId: null,
  ...x,
});

describe('activities', () => {
  it('makes a plain slug, never one of the Planner’s', () => {
    expect(activitySlug('  Brick Piling! ')).toBe('brick-piling');
    expect(activitySlug('Église — clean-up day')).toBe('eglise-clean-up-day');
    expect(activitySlug('Plan B meeting')).toBe('a-plan-b-meeting');
    expect(activitySlug('!!!')).toBe('activity');
    expect(activitySlug('x'.repeat(60))).toHaveLength(40);
  });
  it('offers today’s activities, and last night’s overnight after midnight', () => {
    const list = [
      act({ id: 'today', date: '2027-01-01', startTime: '09:00' }),
      act({ id: 'night', date: '2026-12-31', startTime: '19:00', endTime: '05:00' }),
      act({ id: 'day', date: '2026-12-31', startTime: '09:00', endTime: '16:00' }),
      act({ id: 'next', date: '2027-01-02' }),
    ];
    expect(activitiesFor(list, '2027-01-01').map((a) => a.id)).toEqual(['night', 'today']);
    expect(overnight({ startTime: '19:00', endTime: '05:00' })).toBe(true);
    expect(overnight({ startTime: '09:00', endTime: '16:00' })).toBe(false);
  });
  it('reads as name and times', () => {
    expect(activityLabel({ name: 'Brick piling', startTime: '09:00', endTime: '16:00' })).toBe(
      'Brick piling · 09:00–16:00',
    );
    expect(activityLabel({ name: 'Clean-up', startTime: null, endTime: null })).toBe('Clean-up');
  });
});
