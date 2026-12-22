import { expect, test, type Browser, type Page } from '@playwright/test';
import { addDays, churchDate } from '../../shared/attendance';
import { grant, makeAdmin, openTab, readAll, seedPeople } from './helpers';

// The app doing the looking-up: suggested rotas, the after-service list, guesses on a request,
// no one added twice, missing numbers, families from surnames, and one search for everything.
const today = churchDate(Date.now());
const yesterday = addDays(today, -1);
const person = (name: string, more: Record<string, unknown> = {}) => ({
  name,
  kind: 'member',
  familyId: null,
  phone: null,
  ...more,
});
const mark = (personId: string, state: string) => ({
  personId,
  state,
  serviceId: `${yesterday}~daily-prayer`,
  serviceDate: yesterday,
  meeting: 'Daily Prayer',
});

test.beforeAll(async () => {
  await seedPeople(
    {
      'p-admin': 'Pat Admin',
      'p-eli': 'Eli Elder',
      'p-uma': 'Uma Usher',
      'p-dan': 'Dan Deacon',
      'p-tina': 'Tina Till',
    },
    {
      'config/meetings': { meetings: [{ name: 'Daily Prayer', slug: 'daily-prayer', days: [0, 1, 2, 3, 4, 5, 6] }] },
      'people/p-joel': person('Joel Banda Ngwira', { phone: '0977000111' }),
      'people/p-ann': person('Ann Mwale', { phone: '0977000222' }),
      'people/p-ben': person('Ben Mwale'),
      'people/p-cy': person('Cy Zulu', { familyId: 'f-zulu' }),
      'people/p-di': person('Di Zulu'),
      'families/f-zulu': { name: 'Zulu family' },
      'departments/d-ush': { name: 'Ushers' },
      'departments/d-tra': { name: 'Transport' },
      'roster/r1': { personId: 'p-uma', deptId: 'd-ush', role: 'Member', active: true },
      'roster/r2': { personId: 'p-eli', deptId: 'd-ush', role: 'Ex-Official', active: true },
      'roster/r3': { personId: 'p-dan', deptId: 'd-tra', role: 'Member', active: true },
      [`attendance/${yesterday}~daily-prayer_p-joel`]: mark('p-joel', 'present'),
      [`attendance/${yesterday}~daily-prayer_p-ann`]: mark('p-ann', 'absent'),
      'plans/pl': {
        title: 'Overnight Prayer',
        kind: 'event',
        status: 'planning',
        date: addDays(today, 5),
        open: false,
        members: {},
        memberIds: [],
      },
      'plans/pl/tasks/t1': { title: 'Hire the generator', type: 'item', order: 1, done: false },
      'contributions/R2026-7KQ4M': {
        kind: 'receipt',
        status: 'approved',
        date: addDays(today, -20),
        amount: 120,
        fund: 'Tithe',
        method: 'Cash',
        personId: 'p-joel',
        createdBy: 'x',
      },
      'expenseRequests/REQ-2026-8MN5P': {
        purpose: 'Roof nails',
        amount: 90,
        status: 'submitted',
        date: today,
        route: 'elders',
        need: 2,
        approverIds: [],
        requestedBy: 'x',
        requesterName: 'Dan Deacon',
        category: 'Other',
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'eli@example.com', 'p-eli', ['elder']);
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
  await grant('pat@example.com', 'dan@example.com', 'p-dan', ['deacon']);
  await grant('pat@example.com', 'tina@example.com', 'p-tina', ['treasurer']);
});

const SHOTS = process.env.SHOTS;
async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const ctx = await browser.newContext(
    SHOTS ? { baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } : { baseURL },
  );
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return page;
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const base = () => test.info().project.use.baseURL;
async function find(page: Page, text: string) {
  await page.getByRole('button', { name: 'Search the app' }).click();
  await page.getByRole('searchbox', { name: 'Search the app' }).fill(text);
  return page.getByRole('dialog', { name: 'Search the app' }).getByTestId('found');
}

test('an Elder has the after-service list, and a rota that starts with names', async ({ browser }) => {
  const page = await as(browser, base(), 'eli@example.com');
  const list = page.getByTestId('after-service');
  await expect(list).toContainText('After Daily Prayer', { timeout: 20_000 });
  await expect(list).toContainText('Write the service notes');
  await expect(list).toContainText('Thank those who came (0 of 1 sent)');
  // Ann's check-in was undone: she missed it.
  await expect(list).toContainText('Check on members who missed (0 of 1 sent)');
  await shot(page, 's-after');

  const card = page.getByTestId('today-card').filter({ hasText: 'Daily Prayer' });
  await card.getByRole('button', { name: /Set who is on duty/ }).click();
  const dlg = page.getByRole('dialog');
  // From the Ushers' list, without the one on every department by office.
  await expect(dlg.getByLabel('Ushers: names')).toHaveValue('Uma Usher');
  await shot(page, 's-rota');
  await dlg.getByRole('button', { name: 'Cancel' }).click();

  await list.getByRole('button', { name: /Check on members who missed/ }).click();
  await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible();
  await expect(page.locator('main')).toContainText('Ann Mwale');
  await expect(page.locator('main')).not.toContainText('Joel Banda Ngwira');
});

test('a request for money knows fuel is Transport', async ({ browser }) => {
  const page = await as(browser, base(), 'dan@example.com');
  await openTab(page, 'Approvals');
  await page.getByRole('button', { name: '+ Raise a request' }).click();
  const dlg = page.getByRole('dialog', { name: 'Raise a request' });
  await dlg.getByLabel('What the money is for').fill('Fuel for the bus');
  await expect(dlg.getByLabel('Kind of expense')).toHaveValue(/Transport|Fuel/);
  await expect(dlg.getByLabel('On behalf of (department or person)')).toHaveValue('Transport');
  await shot(page, 's-request');
  // What the person chooses stays.
  await dlg.getByLabel('Kind of expense').selectOption('Other');
  await dlg.getByLabel('What the money is for').fill('Fuel for the bus and van');
  await expect(dlg.getByLabel('Kind of expense')).toHaveValue('Other');
});

test('nobody is added twice, and a missing number is asked for at Check-In', async ({ browser }) => {
  const page = await as(browser, base(), 'uma@example.com');
  await openTab(page, 'Check-In');
  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  const dlg = page.getByRole('dialog', { name: 'Add a member or visitor' });
  await dlg.getByLabel('First name').fill('Joel');
  await dlg.getByLabel(/Last name/).fill('Ngwira');
  await expect(dlg.getByTestId('already')).toContainText('Joel Banda Ngwira');
  await shot(page, 's-already');
  // The same number is surely the same person: Save asks first.
  await dlg.getByLabel('Phone').fill('0977 000 111');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg.getByRole('alert')).toContainText('on the roll already');
  await dlg.getByRole('button', { name: 'Check in Joel Banda Ngwira' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Joel Banda Ngwira checked in' })).toBeVisible();
  expect((await readAll('people')).filter((p) => String(p.data.name).includes('Ngwira'))).toHaveLength(1);

  await page.getByRole('button', { name: 'Check in Ben Mwale' }).click();
  await shot(page, 's-number');
  await page.getByRole('button', { name: 'Add a phone number for Ben Mwale' }).click();
  const ask = page.getByRole('dialog', { name: 'Phone number for Ben Mwale' });
  await ask.getByLabel('Phone').fill('0966 123456');
  await ask.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Number saved for Ben Mwale' })).toBeVisible();
  await expect.poll(async () => (await readAll('people')).find((p) => p.id === 'p-ben')?.data.phone).toContain('966');
});

test('families are suggested from surnames, and made only when someone ticks them', async ({ browser }) => {
  const page = await as(browser, base(), 'uma@example.com');
  await openTab(page, 'People');
  await page.getByRole('button', { name: /Families to suggest \(2\)/ }).click();
  const dlg = page.getByRole('dialog', { name: /Families to suggest/ });
  const mwale = dlg.getByTestId('family-suggestion').filter({ hasText: 'Mwale family' });
  await expect(mwale.getByRole('button', { name: 'Create Mwale family' })).toBeDisabled();
  await mwale.getByLabel('Ann Mwale').check();
  await mwale.getByLabel('Ben Mwale').check();
  await shot(page, 's-families');
  await mwale.getByRole('button', { name: 'Create Mwale family' }).click();
  await expect(dlg.getByRole('status')).toContainText('2 added to Mwale family');
  await dlg.getByRole('button', { name: 'Not one family: Zulu family' }).click();
  await expect(dlg).toContainText('Nothing more to suggest');
  await expect
    .poll(
      async () => (await readAll('people')).filter((p) => p.data.familyId && /Mwale/.test(String(p.data.name))).length,
    )
    .toBe(2);
  expect((await readAll('people')).find((p) => p.id === 'p-di')?.data.familyId).toBeNull();
});

test('one search goes straight to a person, a verse, a hymn, a card or a request', async ({ browser }) => {
  const page = await as(browser, base(), 'eli@example.com');
  const joel = (await find(page, 'ngwira')).filter({ hasText: 'Joel Banda Ngwira' });
  await expect(joel).toBeVisible();
  await shot(page, 's-find');
  await joel.click();
  await expect(page.getByRole('dialog').getByLabel('Phone')).toHaveValue(/977\s?000\s?111/);
  await page.keyboard.press('Escape');

  await (await find(page, 'John 3:16')).filter({ hasText: 'John 3:16' }).click();
  await expect(page.locator('main')).toContainText('For God so loved the world');

  await (await find(page, 'generator')).filter({ hasText: 'Hire the generator' }).click();
  await expect(page.getByTestId('planner')).toContainText('Hire the generator');

  const hymn = (await find(page, 'hymn 1')).first();
  const title = (await hymn.locator('b').textContent())!.replace(/^1\. /, '');
  await hymn.click();
  await expect(page.locator('main')).toContainText(title);

  await (await find(page, '8mn5p')).filter({ hasText: 'Roof nails' }).click();
  await expect(
    page.getByTestId('request').filter({ hasText: 'Roof nails' }).getByRole('button').first(),
  ).toHaveAttribute('aria-expanded', 'true');
  // A receipt is the Treasury's: an Elder does not find it.
  await find(page, 'R2026-7KQ4M');
  await expect(page.getByText('Nothing found for')).toBeVisible();
});

test('the Treasurer finds a receipt by its number, but not the roll or a private plan', async ({ browser }) => {
  const page = await as(browser, base(), 'tina@example.com');
  await (await find(page, '7kq4m')).filter({ hasText: 'R2026-7KQ4M' }).click();
  await expect(page.getByTestId('entry').filter({ hasText: 'R2026-7KQ4M' })).toBeInViewport();
  await shot(page, 's-receipt');
  await find(page, 'generator');
  await expect(page.getByText('Nothing found for')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search the app' }).fill('ngwira');
  await expect(page.getByText('Nothing found for')).toBeVisible();
});
