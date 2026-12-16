import { describe, expect, it } from 'vitest';
import { GUIDE, guideFor } from '../../shared/guide';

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
    expect(guideFor(['member'], 'funded project').mine.map((t) => t.id)).toContain('planner');
    expect(new Set(GUIDE.map((t) => t.id)).size).toBe(GUIDE.length);
  });
});
