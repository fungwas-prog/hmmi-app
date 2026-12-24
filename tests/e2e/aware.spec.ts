import { expect, test, type Page } from '@playwright/test';
import { churchDate } from '../../shared/attendance';
import { makeAdmin, openTab, readAll, seedPeople } from './helpers';

// Pages that know what the others hold: birthdays in Messages, what the church owns and who
// serves where in the Planner, a planned repair put on a project.
const today = churchDate(Date.now());
test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher', 'p-ann': 'Ann Banda' },
    {
      'people/p-ann': { name: 'Ann Banda', kind: 'member', familyId: null, phone: '0977123456', status: 'active' },
      'birthdays/p-ann': { name: 'Ann Banda', md: today.slice(5) },
      'departments/d1': { name: 'Ushers' },
      'roster/r1': { personId: 'p-uma', deptId: 'd1', role: 'Member', active: true, start: null, end: null },
      'assets/a1': { no: 'A1', name: 'Speaker', qty: 2, condition: 'Good', value: 0, planCost: 0 },
      'assets/a2': {
        no: 'A2',
        name: 'Generator',
        qty: 1,
        condition: 'Needs repair',
        value: 0,
        planAction: 'Repair',
        planCost: 900,
        planNeededBy: '2027-03-01',
        planStatus: 'planned',
      },
      'plans/pj': {
        title: 'Hall repairs',
        kind: 'project',
        status: 'planning',
        date: null,
        members: {},
        memberIds: [],
      },
      'plans/ev': {
        title: 'Youth day',
        kind: 'event',
        status: 'planning',
        date: '2027-12-31',
        members: {},
        memberIds: [],
      },
      'plans/ev/tasks/t1': { title: 'Ushers', type: 'general', order: 10, done: false },
      'plans/ev/tasks/t2': { title: 'Hire speakers', type: 'hire', order: 20, done: false, d: {} },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

async function signIn(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('Messages knows this week’s birthdays, with a greeting ready', async ({ page }) => {
  await signIn(page);
  await openTab(page, 'Messages');
  await page.getByRole('tab', { name: 'Birthdays this week (1)' }).click();
  const row = page.getByTestId('msg-row').filter({ hasText: 'Ann Banda' });
  await expect(row).toContainText('Today');
  await expect(row.getByRole('link')).toHaveAttribute('href', /Happy%20birthday%2C%20Ann/);
});

test('the Planner knows what the church owns, and who serves in a card’s department', async ({ page }) => {
  await signIn(page);
  await openTab(page, 'Planner');
  const card = (t: string) => page.getByTestId('card').filter({ hasText: t }).first();
  await card('Hire speakers')
    .getByRole('button', { name: /^Hire speakers/ })
    .click();
  await expect(card('Hire speakers').getByTestId('owned')).toContainText('The church already has: 2 × Speaker (good)');
  await card('Ushers')
    .getByRole('button', { name: /^Ushers/ })
    .click();
  await card('Ushers').getByRole('group', { name: 'From Ushers' }).getByRole('button', { name: 'Uma Usher' }).click();
  await expect
    .poll(async () => (await readAll('plans/ev/tasks')).find((t) => t.id === 't1')?.data.whoIds)
    .toEqual(['p-uma']);
});

test('a repair planned in the Deacons’ list becomes a card on a project', async ({ page }) => {
  await signIn(page);
  await openTab(page, 'Deacons');
  const item = page.getByRole('article').filter({ hasText: 'Generator' });
  await item.getByRole('button', { name: 'Add to a project…' }).click();
  await item.getByLabel('Project for Generator').selectOption({ label: 'Hall repairs' });
  await expect(page.getByRole('status').filter({ hasText: 'Added to Hall repairs' })).toBeVisible();
  await expect
    .poll(async () => {
      const t = (await readAll('plans/pj/tasks')).find((x) => x.data.title === 'Repair: Generator');
      return t ? [t.data.budget, t.data.due] : null;
    })
    .toEqual([900, '2027-03-01']);
});
