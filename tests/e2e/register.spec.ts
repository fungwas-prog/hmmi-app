import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople, openTab } from './helpers';
import { addDays, churchDate, weekNum, weekStart } from '../../shared/attendance';

const MEETINGS = { meetings: [{ name: 'Test Meeting', slug: 'test-meeting', days: [0, 1, 2, 3, 4, 5, 6] }] };
const today = churchDate(Date.now());
const thisWeek = weekStart(today);
const weeksAgo = (n: number) => addDays(thisWeek, -7 * n + 1); // the Monday of that week

function mark(personId: string, date: string, state: 'present' | 'away', reason: string | null = null) {
  const serviceId = `${date}~test-meeting`;
  return {
    [`attendance/${serviceId}_${personId}`]: {
      serviceId,
      serviceDate: date,
      meeting: 'Test Meeting',
      personId,
      state,
      reason,
      note: null,
      by: 'seed',
      tapAt: new Date(),
      updatedAt: new Date(),
    },
  };
}

test.beforeAll(async () => {
  await seedPeople(
    {
      'p-admin': 'Pat Admin',
      'p-usher': 'Uma Usher',
      p1: 'Joseph Mwale',
      p2: 'Ruth Mwale',
      p3: 'Daniel Mwale',
      p4: 'Grace Banda',
    },
    {
      'config/meetings': MEETINGS,
      'families/f1': { name: 'Mwale family' },
      // Two visitors came two weeks ago, with Joseph.
      'people/v1': { name: 'Vera Visitor', kind: 'visitor', status: 'active', familyId: null, phone: null },
      'people/v2': { name: 'Vusi Visitor', kind: 'visitor', status: 'active', familyId: null, phone: null },
      ...mark('v1', weeksAgo(2), 'present'),
      ...mark('v2', weeksAgo(2), 'present'),
      ...mark('p1', weeksAgo(1), 'present'),
      ...mark('p1', weeksAgo(2), 'present'),
      ...mark('p2', weeksAgo(1), 'away', 'Sick'),
      ...mark('p3', weeksAgo(3), 'present'),
      ...mark('p3', weeksAgo(4), 'present'),
    },
  );
  // Put the Mwales in one family (seedPeople writes plain roll records).
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const { doc, updateDoc } = await import('firebase/firestore');
  const env = await initializeTestEnvironment({ projectId: 'demo-hmmi', firestore: { host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [id, role] of [
      ['p1', 'head'],
      ['p2', 'spouse'],
      ['p3', 'child'],
    ])
      await updateDoc(doc(ctx.firestore(), `people/${id}`), { familyId: 'f1', familyRole: role });
  });
  await env.cleanup();
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

async function signInAs(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
}

test('the Register shows weeks, totals, away reasons and who missed the last three weeks', async ({ page }) => {
  await signInAs(page, 'uma@example.com');
  await openTab(page, 'Register');

  const grid = page.getByRole('table');
  await expect(grid.getByRole('columnheader', { name: String(weekNum(thisWeek)), exact: true })).toBeVisible();
  // Ten weeks by default, the last one this week.
  await expect(page.getByTestId('week-total')).toHaveCount(10);
  // Last week: Joseph came; 1 of the 6 active members.
  await expect(page.getByTestId('week-total').nth(8)).toHaveText('1/6');
  // The week before: one member, and two visitors counted beside them, with everyone who came.
  await expect(page.getByTestId('week-total').nth(7)).toContainText('1/6');
  await expect(page.getByTestId('week-total').nth(7).getByTestId('week-visitors')).toHaveText('+2 visitors = 3');

  const row = (name: string) => grid.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) });
  await expect(row('Joseph Mwale').getByRole('cell').nth(8)).toHaveText('✓');
  await expect(row('Joseph Mwale').getByRole('cell').nth(7)).toHaveText('✓');
  await expect(row('Ruth Mwale').getByRole('cell').nth(8)).toHaveAttribute('title', /Sick/);
  // Only weeks with a register count: four of the ten.
  await expect(row('Joseph Mwale').getByRole('cell').nth(10)).toHaveText('2/4');
  // On a phone the names come first; the chart and the notices open with a tap.
  await expect(page.getByTestId('unrecorded')).toBeHidden();
  await page.getByText(/Chart · 4 missed 3 weeks/).click();
  await expect(page.getByTestId('unrecorded')).toContainText('No register for');
  // Joseph came in the later weeks only: coming more.
  await expect(row('Joseph Mwale').getByRole('cell').last()).toHaveText('↗');
  await expect(page.getByRole('img', { name: 'Members present each week' })).toBeVisible();

  // Missed the last 3 weeks: everyone except Joseph (here 1 and 2 weeks ago) and Daniel (3 weeks ago).
  await page.getByText(/Missed the last 3 weeks/).click();
  await expect(page.getByText('Missed the last 3 weeks (4)')).toBeVisible();
  const grace = page.getByTestId('missed').filter({ hasText: 'Grace Banda' });
  await grace.getByRole('button', { name: 'Ask visitation team' }).click();
  await expect(grace).toContainText('✓ With the visitation team');
  await expect(page.getByRole('status')).toContainText('Sent to the visitation team: Grace Banda');

  // By family: the Mwales together, with how often the family came.
  await page.getByRole('tab', { name: 'By family' }).click();
  await expect(grid.getByRole('rowheader', { name: /Mwale family · 3 people · came 33% of the time/ })).toBeVisible();
  await page.getByRole('tab', { name: 'By name' }).click();

  // The grid scrolls inside its box; the page itself never becomes wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Earlier weeks, then back.
  await page.getByRole('button', { name: 'Earlier weeks' }).click();
  await expect(grid.getByRole('columnheader', { name: String(weekNum(thisWeek)), exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'This week' }).click();
  await expect(grid.getByRole('columnheader', { name: String(weekNum(thisWeek)), exact: true })).toBeVisible();
});

test('checking in one family member offers the rest of the family', async ({ page }) => {
  await signInAs(page, 'uma@example.com');
  await openTab(page, 'Check-In');
  await page.getByRole('button', { name: 'Check in Joseph Mwale' }).click();
  await page.getByRole('status').getByRole('button', { name: 'Family (2)' }).click();
  const d = page.getByRole('dialog');
  await expect(d.getByLabel('Ruth Mwale')).toBeChecked();
  await d.getByLabel('Daniel Mwale').uncheck();
  await d.getByRole('button', { name: 'Check in 1' }).click();
  await expect(page.getByTestId('here-count')).toHaveText('2');
  await expect(page.getByRole('button', { name: 'Check in Daniel Mwale' })).toBeVisible();
});
