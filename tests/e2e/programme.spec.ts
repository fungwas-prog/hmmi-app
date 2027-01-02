import { expect, test } from '@playwright/test';
import { makeAdmin, readAll, seedPeople } from './helpers';

// Writing a programme: typed as lines and added in one go, and "+ Add the next item" on an
// item, which adds the item that follows it (never one inside it).
test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-ann': 'Ann Banda', 'p-ben': 'Ben Zulu' },
    {
      'plans/pr': {
        title: 'Night of praise',
        kind: 'event',
        status: 'planning',
        date: '2027-06-05',
        startTime: '18:00',
        endTime: '21:00',
        members: {},
        memberIds: [],
      },
      'plans/pr/tasks/os': { title: 'Order of service', type: 'general', role: 'programme', order: 10, done: false },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

test('a programme is typed as lines; the next item is added after an item, not inside it', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Planner' }).click();
  await expect(page.getByTestId('planner')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.getByRole('button', { name: /^Options/ }).click();
  await page.getByRole('button', { name: 'Programme ›' }).click();

  // Typed the way it is on paper: times, the item, " - " and who.
  const box = page.getByTestId('write-programme');
  await box.locator('summary').click();
  await box
    .getByLabel('Type or paste the programme')
    .fill(
      [
        '1. Opening remarks until 18:30 - Ann Banda',
        'Praise and worship (20 min) - Ben, A Guest',
        '',
        'Main service',
      ].join('\n'),
    );
  // What will be added is shown first: times that run on, and who is on the roll.
  const rows = box.getByTestId('wp-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('18:00 – 18:30');
  await expect(rows.nth(0)).toContainText('Ann Banda ✓');
  await expect(rows.nth(1)).toContainText('18:30 – 18:50');
  await expect(rows.nth(1)).toContainText('Ben Zulu ✓');
  await expect(rows.nth(1)).toContainText('A Guest');
  await expect(rows.nth(2)).toContainText('18:50 – 21:00');
  await box.getByRole('button', { name: 'Add 3 items to the programme' }).click();

  // All three sit under "Order of service", in order, one beside the other.
  const items = async () =>
    (await readAll('plans/pr/tasks'))
      .filter((t) => t.data.type === 'program')
      .sort((a, b) => Number(a.data.order) - Number(b.data.order));
  await expect
    .poll(async () => (await items()).map((t) => [t.data.title, t.data.parentId]), { timeout: 20_000 })
    .toEqual([
      ['Opening remarks', 'os'],
      ['Praise and worship', 'os'],
      ['Main service', 'os'],
    ]);
  expect((await items())[0]!.data.whoIds).toEqual(['p-ann']);
  const sheet = page.getByTestId('program-sheet');
  await expect(sheet.getByTestId('program-item').nth(1)).toContainText('18:30 – 18:50');
  await expect(sheet.getByTestId('program-item').nth(1)).toContainText('Ben Zulu');
  // Months before the day: the timer is not offered, so a stray tap starts nothing.
  await expect(page.getByText('The timer can be started on the day.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0);

  // On an item, "+" adds the item that comes next: after it, beside it.
  await page.getByRole('button', { name: '← Back to planner' }).click();
  const card = (title: string) => page.getByTestId('card').filter({ hasText: title }).first();
  const group = card('Order of service');
  if (!(await card('Opening remarks').count()))
    await group.getByRole('button', { name: /^Order of service/, expanded: false }).click();
  await page
    .getByTestId('card')
    .getByRole('button', { name: /^Opening remarks/, expanded: false })
    .click();
  await page.getByRole('button', { name: '+ Add the next item' }).click();
  await page.getByRole('textbox', { name: 'New card name' }).fill('Welcome song');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect
    .poll(async () => (await items()).map((t) => [t.data.title, t.data.parentId]), { timeout: 20_000 })
    .toEqual([
      ['Opening remarks', 'os'],
      ['Welcome song', 'os'],
      ['Praise and worship', 'os'],
      ['Main service', 'os'],
    ]);
});
