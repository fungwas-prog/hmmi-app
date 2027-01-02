import { expect, test } from '@playwright/test';
import { addDays, churchDate } from '../../shared/attendance';
import { makeAdmin, openTab, readAll, seedPeople } from './helpers';

// An event that has passed asks to be closed; a decline can be taken back for ten minutes;
// and Home prompts for notifications and for those invited who have not signed in.
const today = churchDate(Date.now());
test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-dan': 'Dan Deacon', 'p-ivy': 'Ivy Invited' },
    {
      'plans/past': {
        title: 'Harvest night',
        kind: 'event',
        status: 'planning',
        date: addDays(today, -2),
        members: {},
        memberIds: [],
      },
      'plans/past/tasks/t1': { title: 'Ushers', type: 'general', order: 10, done: false },
      'pendingAccess/ivy@example.com': { personId: 'p-ivy', familyId: null, roles: ['member'] },
      'expenseRequests/REQ-2026-UNDO1': {
        purpose: 'Chairs for the hall',
        amount: 5000,
        neededBy: addDays(today, 7),
        department: 'Deacons',
        fund: 'Equipment',
        category: 'Other',
        route: 'elders',
        need: 1,
        approverIds: [],
        approverNames: [],
        requesterName: 'Dan Deacon',
        requestedBy: 'u-dan',
        date: today,
        status: 'submitted',
        createdAt: new Date(),
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

test('closing a past event, undoing a decline, and the prompts on Home', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

  // The theme for the year: an Admin sets it at the top of Home.
  await page.getByRole('button', { name: /^Set the theme for \d{4}$/ }).click();
  await page.getByPlaceholder('From Prison to Palace').fill('From Prison to Palace');
  await page.getByLabel('Its scripture (optional)').fill('Genesis 41:14');
  await page.getByRole('button', { name: 'Save theme' }).click();
  await expect(page.getByTestId('year-theme')).toContainText('From Prison to Palace');
  await expect(page.getByTestId('year-theme')).toContainText('Genesis 41:14');
  // …and the month's theme under it, set by an Elder (the same one Devotions keeps).
  await page.getByRole('button', { name: /^Set the theme for [A-Z][a-z]+$/ }).click();
  await page.getByPlaceholder('Out of the pit').fill('Out of the pit');
  await page.getByRole('button', { name: 'Save month’s theme' }).click();
  await expect(page.getByTestId('month-theme')).toContainText('Out of the pit');
  await expect
    .poll(async () => (await readAll('devotionThemes'))[0]?.data.title, { timeout: 20_000 })
    .toBe('Out of the pit');

  // Home: notifications are off here, and one person invited has not signed in.
  const push = page.getByTestId('nudge-push');
  await expect(push).toContainText('Turn on notifications');
  const inv = page.getByTestId('nudge-invited');
  await expect(inv).toContainText('1 person invited to the app has not signed in yet');
  await push.getByRole('button', { name: 'Not now' }).click();
  await expect(push).toHaveCount(0);
  await inv.getByRole('button', { name: 'Remind them ›' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Admin');
  await expect(page.getByTestId('waiting-count')).toContainText('1 person has not signed in yet');
  // "Not now" is remembered.
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await openTab(page, 'Home');
  await expect(page.getByTestId('nudge-invited')).toBeVisible();
  await expect(page.getByTestId('nudge-push')).toHaveCount(0);

  // The event of two days ago asks to be closed.
  await openTab(page, 'Planner');
  await expect(page.getByTestId('planner')).toHaveAttribute('data-ready', 'true');
  const ask = page.getByTestId('close-event');
  await expect(ask).toContainText('Harvest night has passed');
  await ask.getByRole('button', { name: 'Close the event ›' }).click();
  const box = page.getByTestId('close-box');
  await expect(box).toContainText('Write what was learned');
  await box.getByRole('button', { name: 'Mark the event done' }).click();
  await expect.poll(async () => (await readAll('plans')).find((p) => p.id === 'past')?.data.status).toBe('done');
  await expect(page.getByTestId('close-box')).toHaveCount(0);
  await page.getByRole('button', { name: '← Back to planner' }).click();
  await expect(page.getByTestId('close-event')).toHaveCount(0);

  // A request declined by a slip of the finger is taken back.
  await openTab(page, 'Approvals');
  const req = page.getByTestId('request').filter({ hasText: 'Chairs for the hall' });
  await req
    .getByRole('button', { name: /Chairs for the hall/ })
    .click()
    .catch(() => {});
  await req.getByRole('button', { name: 'Decline', exact: true }).click();
  await req.getByLabel('Why is it declined?').fill('Tapped by mistake');
  await req.getByRole('button', { name: 'Decline request' }).click();
  const status = async () => (await readAll('expenseRequests')).find((r) => r.id === 'REQ-2026-UNDO1')?.data;
  await expect.poll(async () => (await status())?.status, { timeout: 20_000 }).toBe('rejected');
  const gone = page.getByTestId('request').filter({ hasText: 'Chairs for the hall' });
  await gone.getByRole('button', { name: 'Undo the decline' }).click();
  await expect.poll(async () => (await status())?.status, { timeout: 20_000 }).toBe('submitted');
  expect(Object.keys((await status())!).filter((k) => /^decline|^decidedAt$/.test(k))).toEqual([]);
});
