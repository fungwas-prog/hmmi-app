import { expect, test } from '@playwright/test';
import { makeAdmin, roll, seedPeople } from './helpers';

// The phone's Back button: it closes what is on top (a dialog, a page inside a screen, a
// screen) and never has to be pressed twice for something already closed by its own button.
test.beforeAll(async () => {
  await seedPeople(
    { ...roll(4), 'p-admin': 'Pat Admin' },
    {
      'plans/ev': {
        title: 'Youth day',
        kind: 'event',
        status: 'planning',
        date: '2027-12-31',
        members: {},
        memberIds: [],
      },
      'plans/ev/tasks/t1': { title: 'Ushers', type: 'general', order: 10, done: false },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

test('Back steps out of a dialog, a page in the Planner, a hymn and a screen, in turn', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  const title = page.getByRole('heading', { level: 1 });
  // (The test's Back goes to a fixed place in the history, where a finger's goes one step from
  // wherever it is: so it waits a moment for a step the app is taking away itself.)
  const settle = () => page.waitForTimeout(400);

  // Screens: Home → More → Planner, and back the same way.
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Planner' }).click();
  await expect(title).toHaveText('Planner');
  // A page inside the Planner: the event's details.
  await page.getByRole('button', { name: 'Details for Youth day' }).click();
  await expect(page.getByTestId('plan-page')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('plan-page')).toHaveCount(0);
  await expect(page.getByTestId('plan-card')).toBeVisible();
  // Closed by its own button, a page leaves no step behind: one Back now leaves the Planner.
  await page.getByRole('button', { name: 'Details for Youth day' }).click();
  await page.getByRole('button', { name: '← Back to planner' }).click();
  await expect(page.getByTestId('plan-card')).toBeVisible();
  await settle();
  await page.goBack();
  await expect(title).toHaveText('More');
  await page.goBack();
  await expect(title).toHaveText('HMMI');

  // A dialog: Back closes it and stays on the screen.
  await nav.getByRole('button', { name: 'People' }).click();
  await page.getByTestId('person-row').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(title).toHaveText('People');
  // …and closed with its ×, it leaves no step either.
  await page.getByTestId('person-row').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await settle();
  await page.goBack();
  await expect(title).toHaveText('HMMI');

  // A hymn that is open: Back returns to the number pad, then to More, then to Home.
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Hymns' }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: /^Open/ }).click();
  await expect(page.getByText(/· No\. 2\b/)).toBeVisible({ timeout: 20_000 });
  await page.goBack();
  await expect(page.getByRole('button', { name: '2', exact: true })).toBeVisible();
  await page.goBack();
  await expect(title).toHaveText('More');
  await page.goBack();
  await expect(title).toHaveText('HMMI');
});
