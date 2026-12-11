import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, roll, seedPeople } from './helpers';

// A meeting held every day, so the tests do not depend on which weekday they run.
const MEETINGS = { meetings: [{ name: 'Test Meeting', slug: 'test-meeting', days: [0, 1, 2, 3, 4, 5, 6] }] };

test.beforeAll(async () => {
  await seedPeople({ ...roll(), 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' }, { 'config/meetings': MEETINGS });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

async function openCheckIn(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Check-In' }).click();
  await expect(page.getByTestId('row').first()).toBeVisible();
}

const row = (page: Page, name: string) => page.getByTestId('row').filter({ hasText: name });

test('an usher checks people in, marks someone away and adds a visitor', async ({ page }) => {
  await openCheckIn(page);
  await expect(page.getByRole('heading', { name: 'To check in (145)' })).toBeVisible();

  await page.getByPlaceholder('Search name…').fill('Grace Banda 0');
  await row(page, 'Grace Banda 0').getByRole('button', { name: 'Check in Grace Banda 0' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Grace Banda 0 checked in' })).toBeVisible();
  await expect(page.getByTestId('here-count')).toHaveText('1');

  // Undo needs a second tap, as in Version 55.
  await row(page, 'Grace Banda 0')
    .getByRole('button', { name: /checked in/ })
    .click();
  await row(page, 'Grace Banda 0')
    .getByRole('button', { name: /Tap again to undo/ })
    .click();
  await expect(page.getByTestId('here-count')).toHaveText('0');

  await page.getByPlaceholder('Search name…').fill('Joseph Banda 1');
  await row(page, 'Joseph Banda 1').getByRole('button', { name: 'Away' }).click();
  await page.getByRole('dialog').getByText('Sick').click();
  await page.getByRole('dialog').getByLabel('Note (optional)').fill('In hospital');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByPlaceholder('Search name…').fill('');
  await expect(page.getByRole('heading', { name: 'Away today (1)' })).toBeVisible();
  await expect(row(page, 'Joseph Banda 1')).toContainText('Sick today — In hospital');

  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  await page.getByRole('dialog').getByLabel('First name').fill('Chipo');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Welcome, Chipo! Checked in.' })).toBeVisible();
  await expect(row(page, 'Chipo')).toContainText('Visitor');
  await expect(page.getByTestId('here-count')).toHaveText('1');

  // Everything reached the database: the header dot shows nothing waiting.
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/);
});

test('check-ins made offline wait on the phone and are sent when the signal returns', async ({ page, context }) => {
  await openCheckIn(page);
  await context.setOffline(true);
  await page.getByPlaceholder('Search name…').fill('Mary Banda 2');
  await row(page, 'Mary Banda 2').getByRole('button', { name: 'Check in Mary Banda 2' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'saved on this phone' })).toBeVisible();
  await expect(row(page, 'Mary Banda 2')).toContainText('⏳');
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).toContainText('1');

  await context.setOffline(false);
  await expect(row(page, 'Mary Banda 2')).toContainText('✓', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 20_000,
  });
});

test('Check-In opens offline in under a second (Phase 1 gate)', async ({ page, context }) => {
  await openCheckIn(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));
  await page.reload();
  await expect(page.getByTestId('row').first()).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('row').first()).toBeVisible();
  const ms = await page.evaluate(() => performance.now());
  console.log(`Offline cold start to a usable Check-In: ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(1000);
  // 143 people, the admin, the usher and the visitor added in the first test.
  await expect(page.getByTestId('row')).toHaveCount(146);
  await context.setOffline(false);
});

test('an Elder applies a late change from the Conflicts list', async ({ page }) => {
  const late = '2026-01-03~test-meeting';
  await seedPeople(
    { 'p-admin': 'Pat Admin', p001: 'Joseph Banda 1' },
    {
      'config/meetings': MEETINGS,
      'conflicts/op-late': {
        path: `attendance/${late}_p001`,
        data: {
          serviceId: late,
          serviceDate: '2026-01-03',
          meeting: 'Test Meeting',
          personId: 'p001',
          state: 'present',
          reason: null,
          note: null,
        },
        label: 'Check in Joseph Banda 1',
        by: 'u-someone',
        device: 'web-usher',
        tapAt: new Date('2026-01-05T08:00:00Z'),
        createdAt: new Date('2026-01-05T08:00:00Z'),
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('heading', { name: 'Conflicts (1)' })).toBeVisible();
  await expect(page.getByText('Check in Joseph Banda 1')).toBeVisible();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { name: 'Conflicts (0)' })).toBeVisible();
  // The Elder's write was accepted: nothing waits or needs attention.
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: 'Changes on this phone' }).getByRole('img')).toHaveAccessibleName(
    'Up to date',
  );
});
