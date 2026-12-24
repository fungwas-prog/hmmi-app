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
      'plans/ev/tasks/t1': { title: 'Ushers', type: 'general', order: 10, done: false, d: { need: 3 } },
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

test('Back steps through the tabs inside a screen before it leaves the screen', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  const title = page.getByRole('heading', { level: 1 });
  const settle = () => page.waitForTimeout(400);

  // Finance: Overview → Receipts → Pledges, and back the same way, then out to More.
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Finance' }).click();
  const parts = page.getByRole('navigation', { name: 'Parts of Finance' });
  const on = (name: string) => expect(parts.getByRole('button', { name })).toHaveAttribute('aria-current', 'page');
  await on('Overview');
  await parts.getByRole('button', { name: 'Receipts' }).click();
  await parts.getByRole('button', { name: 'Pledges' }).click();
  await on('Pledges');
  await page.goBack();
  await on('Receipts');
  await page.goBack();
  await on('Overview');
  await expect(title).toHaveText('Finance');
  await page.goBack();
  await expect(title).toHaveText('More');

  // To and fro between two tabs does not pile steps up: one Back, then out.
  await page.getByRole('button', { name: 'People' }).click();
  const tab = (name: string) => page.getByRole('tab', { name });
  await tab('Families').click();
  await tab('People').click();
  await tab('Families').click();
  await expect(tab('Families')).toHaveAttribute('aria-selected', 'true');
  await settle();
  await page.goBack();
  await expect(tab('People')).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(title).toHaveText('More');

  // The screen's own “Back to More” leaves no step: Back from More is then Home.
  await page.getByRole('button', { name: 'Admin' }).click();
  await page.getByRole('tab').nth(1).click();
  await expect(page.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Back to More' }).click();
  await expect(title).toHaveText('More');
  await settle();
  await page.goBack();
  await expect(title).toHaveText('HMMI');

  // Leaving a screen from one of its tabs by the bottom bar: Back returns to that screen.
  await nav.getByRole('button', { name: 'People' }).click();
  await tab('Families').click();
  await nav.getByRole('button', { name: 'More' }).click();
  await expect(title).toHaveText('More');
  await page.goBack();
  await expect(title).toHaveText('People');
  await settle();
  await page.goBack();
  await expect(title).toHaveText('HMMI');
});

test('a link in a message opens the app at that card; one that is not there says so', async ({ page }) => {
  const signIn = async () => {
    await page.waitForFunction(() => '__hmmiTestSignIn' in window);
    await page.evaluate(() =>
      (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
    );
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  };
  // Opened before signing in: the card is there once signed in.
  await page.goto('/?tab=planner&plan=ev&card=t1');
  await signIn();
  await expect(page.getByTestId('card-page').locator('.titlein')).toHaveValue('Ushers');
  // The address is tidied, so that a reload does not open it again.
  expect(new URL(page.url()).search).toBe('');
  // The phone's Back leaves the card for the Planner's cards.
  await page.goBack();
  await expect(page.getByTestId('plan-card')).toBeVisible();

  // The event alone.
  await page.goto('/?tab=planner&plan=ev');
  await expect(page.getByTestId('plan-page').locator('.titlein')).toHaveValue('Youth day');

  // A card that has gone: its event, and a word about it.
  await page.goto('/?tab=planner&plan=ev&card=gone');
  await expect(page.getByTestId('link-note')).toContainText('That card is not open to you');
  await expect(page.getByTestId('plan-page')).toBeVisible();
  // An event that is not there: the Planner as usual.
  await page.goto('/?tab=planner&plan=nothere&card=t1');
  await expect(page.getByTestId('link-note')).toContainText('That event is not open to you');
  await expect(page.getByTestId('plan-card')).toBeVisible();

  // A message asking for helpers carries the link to its card.
  await page.goto('/?tab=planner&plan=ev&card=t1');
  const card = page.getByTestId('card-page');
  await expect(card).toBeVisible();
  const hrefs = await card
    .locator('a[href^="https://wa.me/"]')
    .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const withText = hrefs.filter((h) => h.includes('text='));
  expect(withText.length).toBeGreaterThan(0);
  for (const h of withText)
    expect(decodeURIComponent(h)).toContain(`${new URL(page.url()).origin}/?tab=planner&plan=ev&card=t1`);
});
