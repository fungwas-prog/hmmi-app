import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

// The Planner as cards (shared/cards.ts): an event, its cards inside cards, a card's details,
// the lists across the planner, and the program for the night.

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-una': 'Una Usher', 'p-zed': 'Zed Member' },
    { 'people/p-una': { name: 'Una Usher', kind: 'member', familyId: null, phone: '0977123456' } },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'una@example.com', 'p-una', ['usher']);
  await grant('pat@example.com', 'zed@example.com', 'p-zed', ['member']);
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
async function openPlanner(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Planner' }).count())
    await nav.getByRole('button', { name: 'Planner' }).click();
  else {
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Planner' }).click();
  }
  await expect(page.getByTestId('planner-tiles')).toBeVisible();
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const card = (page: Page, title: string) => page.getByTestId('card').filter({ hasText: title }).first();
async function addCard(scope: ReturnType<Page['locator']>, page: Page, name: string, type?: string) {
  await scope.getByRole('button', { name: '+ Add card' }).last().click();
  await page.getByRole('textbox', { name: 'New card name' }).fill(name);
  if (type) await page.getByRole('combobox', { name: 'Card type' }).selectOption({ label: type });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
}

test('an event as cards: details, blockers, money, the program on the night', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);

  // An Elder starts the event.
  await pat.getByRole('button', { name: '+ New event or project' }).click();
  const form = pat.getByTestId('start-plan');
  await form.getByLabel('Name').fill('Crossover night');
  await form.getByLabel('Date').fill('2027-12-31');
  await form.getByLabel('Venue').fill('Church hall');
  await form.getByRole('button', { name: 'Start it' }).click();
  const plan = pat.getByTestId('plan-card').filter({ hasText: 'Crossover night' });
  await expect(plan).toContainText('Event · Fri, 31 Dec 2027');

  // Cards inside cards: a programme with an item (its type guessed from the name), and a hire.
  await addCard(plan, pat, 'Programme');
  await card(pat, 'Programme').getByRole('button', { name: 'Programme General', exact: true }).click();
  await addCard(card(pat, 'Programme'), pat, 'Opening prayer');
  await expect(card(pat, 'Opening prayer')).toContainText('Programme item');
  await expect(card(pat, 'Opening prayer')).toContainText('No start time');
  await addCard(plan, pat, 'Hire genset');
  await expect(card(pat, 'Hire genset')).toContainText('Hire');
  await expect(card(pat, 'Hire genset')).toContainText('No hire amount');
  await shot(pat, 'pl-1-tree');

  // The program item's details: times, and who leads it (on the roll), confirmed.
  await card(pat, 'Opening prayer').getByRole('button', { name: 'Details for Opening prayer' }).click();
  const page1 = pat.getByTestId('card-page');
  await page1.getByLabel('Start time').fill('21:00');
  await page1.getByLabel('Start time').blur();
  await page1.getByLabel('End time').fill('21:15');
  await page1.getByLabel('End time').blur();
  await page1.getByLabel('Add the person leading').fill('Una Usher');
  await page1.getByLabel('Add the person leading').press('Enter');
  await expect(page1.getByTestId('card-person')).toContainText('Leading');
  await expect(page1.getByTestId('card-person').getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
    'href',
    'https://wa.me/260977123456',
  );
  await page1.getByLabel('Attendance confirmed').selectOption('Yes');
  await expect(page1.locator('.pills').first()).toContainText('Ready');
  await shot(pat, 'pl-2-details');
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  await expect(card(pat, 'Opening prayer')).toContainText('Una Usher');

  // The hire: amount and day, someone responsible, part paid: the balance shows.
  await card(pat, 'Hire genset').getByRole('button', { name: 'Details for Hire genset' }).click();
  await page1.getByLabel('Hire amount (K)').fill('900');
  await page1.getByLabel('Hire amount (K)').blur();
  await page1.getByLabel('Day of use').fill('2027-12-31');
  await page1.getByLabel('Day of use').blur();
  await page1.getByLabel('Add the person responsible').fill('Br. Tembo');
  await page1.getByLabel('Add the person responsible').press('Enter');
  await page1.getByLabel('Amount paid (K)').fill('400');
  await page1.getByLabel('Amount paid (K)').blur();
  await expect(page1).toContainText('Part-paid');
  // The quotation's photo is kept with the card.
  await page1.getByRole('combobox', { name: 'What it is' }).selectOption('Quotation');
  await page1.getByLabel('Photo or PDF').setInputFiles({
    name: 'quote.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(page1.getByTestId('attachment')).toContainText('Quotation', { timeout: 20_000 });
  // What is still owed goes to the Treasury as a request, through Approvals.
  const money = page1.getByTestId('money-request');
  await money.getByRole('button', { name: 'Request K500 for this card' }).click();
  await expect(money.getByRole('status')).toContainText(/Request REQ-\d{4}-\w{5} for K500 sent/);
  await expect(money).toContainText('K500 has been asked of the Treasury for this card', { timeout: 30_000 });
  await expect(money.getByRole('button', { name: /^Request K/ })).toHaveCount(0);
  await expect
    .poll(async () => (await readAll('expenseRequests')).map((r) => r.data))
    .toEqual([
      expect.objectContaining({
        purpose: 'Crossover night: Hire genset',
        amount: 500,
        fromTask: true,
        department: 'Planner',
        route: 'direct',
        status: 'submitted',
      }),
    ]);
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  await expect(card(pat, 'Hire genset')).toContainText('Balance K500');
  await expect(pat.getByTestId('planner-tiles')).toContainText('K900');
  await shot(pat, 'pl-3-tree');

  // The lists: nothing is blocked now; transport shows none.
  await pat.getByRole('button', { name: 'No blockers' }).click();
  await expect(pat.getByRole('heading', { name: 'Nothing is blocked' })).toBeVisible();
  await pat.getByRole('button', { name: '← Back to planner' }).click();

  // The program for the night: the item in order, crossed out with the time.
  await pat.getByRole('button', { name: 'Programme ›' }).click();
  const sheet = pat.getByTestId('program-sheet');
  await expect(sheet.getByTestId('program-item')).toContainText('Opening prayer');
  await expect(sheet.getByTestId('program-item')).toContainText('21:00 – 21:15');
  await expect(sheet.getByTestId('program-item')).toContainText('Una Usher');
  await expect(pat.getByTestId('countdown')).toContainText('Up next');
  await pat.getByTestId('countdown').getByRole('button', { name: 'Start' }).click();
  await expect(pat.getByTestId('countdown')).toContainText('left');
  await shot(pat, 'pl-4-program');
  await sheet.getByRole('button', { name: 'Cross out: Opening prayer' }).click();
  await expect(sheet.getByTestId('program-item')).toContainText('Done at');
  await expect(pat.getByTestId('countdown')).toContainText('Programme finished');

  // What is stored: the card's type, its details, its cost and payment.
  await expect
    .poll(async () => {
      const plans = await readAll('plans');
      const tasks = await readAll(`plans/${plans[0]!.id}/tasks`);
      return tasks.find((t) => t.data.title === 'Hire genset')?.data;
    })
    .toMatchObject({
      type: 'hire',
      d: { hireAmt: 900, useDay: '2027-12-31' },
      budget: 900,
      spent: 400,
      whoOthers: ['Br. Tembo'],
    });

  // A member not on the team does not see the event (it is not open to the church yet).
  const zed = await as(browser, base, 'zed@example.com');
  await openPlanner(zed);
  await expect(zed.getByTestId('plan-card')).toHaveCount(0);

  // A team on the hire card: Zed sees everything in that item and its money, and nothing else.
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  await card(pat, 'Hire genset').getByRole('button', { name: 'Details for Hire genset' }).click();
  const team = pat.getByTestId('card-team');
  await team.getByRole('button', { name: 'Set up a team' }).click();
  await team.getByLabel('Add a team member').fill('Zed Member');
  await team.getByLabel('Add a team member').press('Enter');
  const member = team.getByTestId('team-member').filter({ hasText: 'Zed Member' });
  await member.getByLabel('Can see', { exact: true }).selectOption('all');
  await member.getByLabel('Can see money').check();

  // View as: Pat sees the planner as Zed does.
  await member.getByRole('button', { name: 'View as Zed Member ›' }).click();
  await expect(pat.getByTestId('viewing-as')).toContainText('Viewing as Zed Member');
  await pat.getByRole('button', { name: 'Back to yourself' }).click();
  await expect(pat.getByTestId('viewing-as')).toHaveCount(0);

  // Zed is now on the event: the hire card with its money, but not the programme.
  await zed.reload();
  await openPlanner(zed);
  await expect(zed.getByTestId('plan-card')).toContainText('Crossover night');
  await expect(card(zed, 'Hire genset')).toContainText('K900');
  await expect(zed.getByTestId('card').filter({ hasText: 'Opening prayer' })).toHaveCount(0);
  await expect(zed.getByTestId('card').filter({ hasText: 'Programme' })).toHaveCount(0);
  await shot(zed, 'pl-5-zed');
});
