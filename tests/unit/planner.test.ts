import { describe, expect, it } from 'vitest';
import { TEMPLATES, budgetTotal, countdown, datedTasks, overdue, type PlanTask } from '../../shared/planner';
import { screensFor } from '../../shared/roles';

describe('the Planner', () => {
  it('starts a crossover plan with its programme and tasks dated back from the night', () => {
    const cross = TEMPLATES.find((t) => t.name === 'Crossover night')!;
    expect(cross.programme.map((p) => p.item)).toContain('Countdown');
    const tasks = datedTasks(cross, '2026-12-31', '2026-12-14');
    expect(tasks[0]).toEqual({ title: 'Confirm the preacher and programme', due: '2026-12-14' });
    expect(tasks.find((t) => t.title.startsWith('Generator'))!.due).toBe('2026-12-26');
  });

  it('counts down, totals the budget and finds late tasks', () => {
    expect(countdown('2026-12-31', '2026-12-14')).toBe('in 17 days');
    expect(countdown('2026-12-15', '2026-12-14')).toBe('tomorrow');
    expect(countdown('2026-12-10', '2026-12-14')).toBe('4 days ago');
    expect(
      budgetTotal([
        { id: 'a', item: 'x', amount: 100.1, requestId: null },
        { id: 'b', item: 'y', amount: 50.2, requestId: null },
      ]),
    ).toBe(150.3);
    const t = (id: string, due: string | null, done = false): PlanTask => ({ id, title: id, who: null, due, done });
    expect(
      overdue([t('a', '2026-12-10'), t('b', '2026-12-20'), t('c', '2026-12-01', true), t('d', null)], '2026-12-14').map(
        (x) => x.id,
      ),
    ).toEqual(['a']);
  });

  it('is for leaders', () => {
    expect(screensFor(['member'])).not.toContain('planner');
    expect(screensFor(['member', 'usher'])).toContain('planner');
  });
});
