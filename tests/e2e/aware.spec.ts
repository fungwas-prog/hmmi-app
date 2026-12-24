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
      // A pledge of Pat's own, and a gift towards it that the Treasury has confirmed.
      'pledges/pl1': {
        giverName: 'Pat Admin',
        personId: 'p-admin',
        familyId: null,
        fund: 'Building Fund',
        planId: null,
        amount: 500,
        date: '2026-12-01',
        note: null,
        status: 'open',
      },
      'contributions/R2026-AAAAA': {
        kind: 'receipt',
        date: '2026-12-05',
        fund: 'Building Fund',
        amount: 200,
        method: 'Cash',
        status: 'approved',
        pledgeId: 'pl1',
        personId: 'p-admin',
        giverName: 'Pat Admin',
      },
      // An event that is over, with its programme and what was learned.
      'plans/old': {
        title: 'Harvest thanksgiving',
        kind: 'event',
        status: 'done',
        date: '2026-11-01',
        description: 'Give thanks',
        members: {},
        memberIds: [],
      },
      'plans/old/tasks/o0': { title: 'Order of service', type: 'general', order: 10, done: true, role: 'programme' },
      'plans/old/tasks/o1': {
        title: 'Opening prayer',
        type: 'program',
        parentId: 'o0',
        order: 10,
        done: true,
        time: '09:00',
        whoOthers: ['Eli Elder'],
        d: { mins: 10, end: '09:10', took: 12 },
      },
      'plans/old/tasks/o2': {
        title: 'Review: what we learned',
        type: 'general',
        order: 20,
        done: true,
        d: { review: true, worked: 'Starting on time' },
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
  // Asked for a second time, it is not put there twice.
  await item.getByRole('button', { name: 'Add to a project…' }).click();
  await item.getByLabel('Project for Generator').selectOption({ label: 'Hall repairs' });
  await expect(page.getByRole('status').filter({ hasText: 'Generator is already on Hall repairs' })).toBeVisible();
  expect((await readAll('plans/pj/tasks')).filter((x) => x.data.title === 'Repair: Generator')).toHaveLength(1);
});

test('Home shows my own pledge and what has come in; the Library keeps a past event’s papers', async ({ page }) => {
  await signIn(page);
  // The Treasury's figures are brought up to date when Finance is opened: so is each person's own pledge.
  await openTab(page, 'Finance');
  await expect
    .poll(async () => (await readAll('myPledges')).find((d) => d.id === 'p-admin')?.data.pledges, { timeout: 20_000 })
    .toEqual([{ fund: 'Building Fund', amount: 500, given: 200, date: '2026-12-01' }]);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  const mine = page.getByTestId('my-pledge');
  await expect(mine).toContainText('Building Fund');
  await expect(mine).toContainText('K 500.00 promised · K 200.00 received · K 300.00 to go');
  // Worked out again with nothing changed, a person's own figures are left as they are (not rewritten).
  const stamp = async (path: string, id: string) =>
    JSON.stringify((await readAll(path)).find((d) => d.id === id)?.data.at ?? null);
  await page.waitForTimeout(6000); // (the second, later asking that follows opening Finance)
  const [sum, own] = [await stamp('treasury', 'summary'), await stamp('myPledges', 'p-admin')];
  await openTab(page, 'Finance');
  await expect.poll(() => stamp('treasury', 'summary'), { timeout: 20_000 }).not.toBe(sum);
  expect(await stamp('myPledges', 'p-admin')).toBe(own);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();

  await openTab(page, 'Library');
  await page.getByRole('tab', { name: 'Documents' }).click();
  const papers = page.getByTestId('event-papers');
  await papers.getByRole('button', { name: /Harvest thanksgiving/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Harvest thanksgiving' });
  await expect(dlg).toContainText('What worked well: Starting on time');
  await expect(dlg).toContainText('Opening prayer');
  await expect(dlg).toContainText('took 12 min');
});

test('Check-In says who has a job at tonight’s event, once whoever keeps it has opened the Planner', async ({
  page,
  browser,
}, info) => {
  // An event today, with Ann on a card; Pat (who keeps it) opens the Planner.
  await signIn(page);
  await openTab(page, 'Planner');
  await page.getByRole('button', { name: '+ New event or project' }).click();
  const form = page.getByTestId('start-plan');
  await form.getByLabel('Name').fill('Prayer night');
  await form.getByLabel('Date').fill(today);
  await form.getByRole('button', { name: 'Start it' }).click();
  const plan = page.getByTestId('plan-card').filter({ hasText: 'Prayer night' });
  await plan
    .getByRole('button', { name: /^\+ Add to / })
    .last()
    .click();
  await page.getByRole('textbox', { name: 'New card name' }).fill('Sound desk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const card = plan.getByTestId('card').filter({ hasText: 'Sound desk' });
  await card.getByRole('button', { name: /^Sound desk/ }).click();
  await card.getByRole('combobox').fill('Ann Banda');
  await card.getByRole('combobox').press('Enter');
  // Job names only reach the door: never what a card costs.
  await expect
    .poll(async () => (await readAll('activities')).find((a) => a.data.name === 'Prayer night')?.data.jobs, {
      timeout: 20_000,
    })
    .toEqual({ 'p-ann': 'Sound desk' });

  // An usher at the door sees it under Ann's name, and in the message when she is checked in.
  const { grant } = await import('./helpers');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
  const uma = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await uma.goto('/');
  await uma.waitForFunction(() => '__hmmiTestSignIn' in window);
  await uma.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await expect(uma.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await openTab(uma, 'Check-In');
  await uma.getByRole('combobox').first().selectOption({ label: 'Prayer night' });
  const row = uma.getByTestId('row').filter({ hasText: 'Ann Banda' });
  await expect(row).toContainText('Job: Sound desk');
  await row.getByRole('button', { name: /Check in/ }).click();
  await expect(uma.getByRole('status').filter({ hasText: 'has a job: Sound desk' })).toBeVisible();
});
