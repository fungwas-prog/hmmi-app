import { PLANNER_ON } from '../../shared/roles';
import { describe, expect, it } from 'vitest';
import { GUIDE, PAGE_HELP, guideFor, pageHelp } from '../../shared/guide';

describe('the user guide', () => {
  it('puts each person’s topics first and can be searched', () => {
    const member = guideFor(['member']);
    expect(member.mine.map((t) => t.id)).toContain('bible');
    expect(member.mine.map((t) => t.id)).not.toContain('finance');
    expect(member.other.map((t) => t.id)).toContain('finance');
    expect(guideFor(['member', 'treasurer']).mine.map((t) => t.id)).toContain('finance');
    expect(guideFor(['member', 'admin']).other).toEqual([]);
    expect(guideFor(['member', 'usher'], 'receipt photo').mine.map((t) => t.id)).toContain('expenses');
    expect(guideFor(['member'], 'receipt photo').mine.map((t) => t.id)).not.toContain('bible');
    // The Planner's topic shows only while the Planner is on.
    expect(guideFor(['member'], 'funded project').mine.some((t) => t.id === 'planner')).toBe(PLANNER_ON);
    expect(new Set(GUIDE.map((t) => t.id)).size).toBe(GUIDE.length);
  });
});

describe('the “?” on each page', () => {
  it('has help for every page, from topics that exist', () => {
    for (const [tab, ids] of Object.entries(PAGE_HELP)) {
      expect(ids.length, tab).toBeGreaterThan(0);
      for (const id of ids)
        expect(
          GUIDE.some((t) => t.id === id),
          `${tab}: ${id}`,
        ).toBe(true);
    }
  });
  it('shows a member their own part, and the team theirs', () => {
    expect(pageHelp('care', ['member']).map((t) => t.id)).toEqual(['care']);
    expect(pageHelp('care', ['member', 'care']).map((t) => t.id)).toEqual(['care', 'care-team']);
    expect(pageHelp('deacons', ['member', 'deacon']).map((t) => t.id)).toEqual(['deacons']);
    expect(pageHelp('checkin', ['member', 'usher'])[0]!.steps.join(' ')).toContain('Add an activity');
  });
});
