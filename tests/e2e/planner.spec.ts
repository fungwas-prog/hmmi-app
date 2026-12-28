import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, patch, readAll, seedPeople } from './helpers';
import { churchDate } from '../../shared/attendance';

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
  await expect(page.getByTestId('planner')).toHaveAttribute('data-ready', 'true');
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const card = (page: Page, title: string) => page.getByTestId('card').filter({ hasText: title }).first();
async function addCard(scope: ReturnType<Page['locator']>, page: Page, name: string, type?: string) {
  await scope
    .getByRole('button', { name: /^\+ Add to / })
    .last()
    .click();
  await page.getByRole('textbox', { name: 'New card name' }).fill(name);
  if (type) await page.getByRole('combobox', { name: 'Card type' }).selectOption({ label: type });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
}

/** Opens a card in the list (its quick answers, or the cards inside it). */
const open = (page: Page, title: string) =>
  page
    .getByTestId('card')
    .getByRole('button', { name: new RegExp(`^${title}`), expanded: false })
    .click();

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
  await expect(card(pat, 'Programme')).toContainText('Needs someone');
  await open(pat, 'Programme');
  await addCard(card(pat, 'Programme'), pat, 'Opening prayer');
  await expect(card(pat, 'Opening prayer')).toContainText('No start time +2');
  await addCard(plan, pat, 'Hire genset');
  await expect(card(pat, 'Hire genset')).toContainText('No hire amount');
  await shot(pat, 'pl-1-tree');

  // The program item's details: times, and who leads it (on the roll), confirmed.
  await open(pat, 'Opening prayer');
  await pat.getByRole('button', { name: 'Details for Opening prayer' }).click();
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

  // The hire: its amount and day answered in the list; then, on its page, who and what is paid.
  await open(pat, 'Hire genset');
  const quick = card(pat, 'Hire genset').getByTestId('quick');
  await quick.getByLabel('Hire amount (K)').fill('900');
  await quick.getByLabel('Hire amount (K)').blur();
  await quick.getByLabel('Day of use').fill('2027-12-31');
  await expect(quick.getByLabel('Day of use')).toHaveCount(0);
  await expect(card(pat, 'Hire genset')).toContainText('Needs someone');
  await card(pat, 'Hire genset').getByRole('button', { name: 'Details for Hire genset' }).click();
  await expect(page1.getByLabel('Hire amount (K)')).toHaveValue('900');
  await page1.getByLabel('Add the person responsible').fill('Br. Tembo');
  await page1.getByLabel('Add the person responsible').press('Enter');
  await page1.getByLabel('Amount paid (K)').fill('400');
  await page1.getByLabel('Amount paid (K)').blur();
  await expect(page1).toContainText('Part-paid');
  // The quotation's photo is kept with the card.
  await page1.getByText('Quotes, receipts and photos', { exact: true }).first().click();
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
  await money.getByRole('button', { name: 'Sure? Send K500 to the Treasury' }).click();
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
  await expect(pat.getByTestId('planner-summary')).toContainText('K400 paid of K900');
  await shot(pat, 'pl-3-tree');

  // Everything has what it needs: nothing to sort out.
  await expect(pat.getByRole('button', { name: /^To sort out/ })).toHaveCount(0);

  // The program for the night: the item in order, crossed out with the time.
  await pat.getByRole('button', { name: /^Options/ }).click();
  await pat.getByRole('button', { name: 'Programme ›' }).click();
  const sheet = pat.getByTestId('program-sheet');
  await expect(sheet.getByTestId('program-item')).toContainText('Opening prayer');
  await expect(sheet.getByTestId('program-item')).toContainText('21:00 – 21:15');
  await expect(sheet.getByTestId('program-item')).toContainText('Una Usher');
  await expect(pat.getByTestId('countdown')).toContainText('Up next');
  // Days before, the timer is not offered (a stray tap while planning starts nothing); on the day it is.
  await expect(pat.getByTestId('countdown')).toContainText('The timer can be started on the day.');
  const night = (await readAll('plans')).find((x) => x.data.date === '2027-12-31')!;
  await patch(`plans/${night.id}`, { date: churchDate(Date.now()) });
  await pat.getByTestId('countdown').getByRole('button', { name: 'Start' }).click();
  await expect(pat.getByTestId('countdown')).toContainText('left');
  // When the night will end at this rate, beside what was planned.
  await expect(pat.getByTestId('finish')).toContainText(/Expected finish \d\d:\d\d/);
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
  await pat.getByText('Team and access', { exact: true }).click();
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

test('to sort out, job by job; and a helper’s own jobs', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New event or project' }).click();
  const form = pat.getByTestId('start-plan');
  await form.getByLabel('Name').fill('Harvest day');
  await form.getByLabel('Date').fill('2027-10-10');
  await form.getByRole('button', { name: 'Start it' }).click();
  const plan = pat.getByTestId('plan-card').filter({ hasText: 'Harvest day' });
  await addCard(plan, pat, 'Bulbs ×10', 'Purchase or printing');
  await addCard(plan, pat, 'Ushers', 'General');
  await open(pat, 'Ushers');
  await card(pat, 'Ushers').getByRole('button', { name: '+ Add to Ushers' }).click();
  await pat.getByRole('combobox', { name: 'Card type' }).selectOption({ label: 'Person' });
  await pat.getByRole('combobox', { name: 'Person' }).fill('Una Usher');
  await pat.getByRole('combobox', { name: 'Person' }).press('Enter');
  await pat.getByRole('button', { name: 'Add', exact: true }).click();

  // The quantity came from the name; the rest is asked for one job at a time, and answered there.
  await expect(plan).toContainText('10');
  await pat.getByRole('button', { name: /^To sort out/ }).click();
  const row = pat.getByTestId('sort-out').filter({ hasText: 'Bulbs ×10' });
  await pat.getByRole('button', { name: /needs? someone$/ }).click();
  await row.getByLabel('Who is responsible?').fill('Una Usher');
  await row.getByLabel('Who is responsible?').press('Enter');
  await expect(row.getByLabel('Who is responsible?')).toHaveCount(0);
  await pat.getByRole('button', { name: /needs? a price or amount$/ }).click();
  await expect(row.getByLabel('Quantity')).toHaveCount(0);
  await row.getByLabel('Unit price (K)').fill('25');
  await row.getByLabel('Unit price (K)').blur();
  await expect(row.getByLabel('Unit price (K)')).toHaveCount(0);
  await expect(pat.getByRole('button', { name: /to confirm$/ })).toBeVisible();
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  await expect(card(pat, 'Bulbs ×10')).toContainText('10 × K25');

  // Una is on two cards but not on the event: she is let in, to her own cards only.
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await expect(una.getByTestId('my-job')).toHaveCount(0);
  await plan.getByRole('button', { name: 'Details for Harvest day' }).click();
  await pat.getByTestId('not-on-event').getByRole('button', { name: 'Let them see their own cards' }).click();
  await expect(pat.getByTestId('not-on-event')).toHaveCount(0);

  // She starts with her jobs: says she is coming, gives the date, and marks one done.
  const jobs = una.getByTestId('my-job');
  await expect(jobs).toHaveCount(2, { timeout: 15_000 });
  await expect(una.getByTestId('planner')).not.toContainText('K250');
  await jobs.filter({ hasText: 'Ushers' }).getByRole('button', { name: 'Yes, I’ll be there' }).click();
  await expect(jobs.filter({ hasText: 'Ushers' })).toContainText('You said you will be there');
  await shot(una, 'pl-6-myjobs');
  await una.getByRole('button', { name: 'Done: Bulbs ×10' }).click();
  await expect(una.getByRole('heading', { name: 'My jobs: 1' })).toBeVisible();
  const stored = async () => {
    const p = (await readAll('plans')).find((x) => x.data.title === 'Harvest day')!;
    return Object.fromEntries((await readAll(`plans/${p.id}/tasks`)).map((t) => [t.data.title, t.data]));
  };
  await expect.poll(stored).toMatchObject({
    'Una Usher': { d: { confirmed: 'Yes' } },
    'Bulbs ×10': { done: true, budget: 250, whoIds: ['p-una'] },
  });
});

test('who is coming: asked in the app and by one WhatsApp message; Home shows the event and the job', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const zed = await as(browser, base, 'zed@example.com');
  await zed.context().grantPermissions(['notifications']);
  await zed.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await zed.getByRole('button', { name: 'Turn on notifications' }).click();
  await expect(zed.getByRole('status').filter({ hasText: 'Notifications are on' })).toBeVisible();

  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New event or project' }).click();
  const form = pat.getByTestId('start-plan');
  await form.getByLabel('Name').fill('Night of prayer');
  await form.getByLabel('Date').fill(day);
  await form.getByRole('button', { name: 'Start it' }).click();
  const plan = pat.getByTestId('plan-card').filter({ hasText: 'Night of prayer' });
  for (const [title, time, who] of [
    ['Opening prayer', '19:00', 'Zed Member'],
    ['Praise', '20:00', 'Una Usher'],
  ]) {
    await addCard(plan, pat, title!, 'Programme item');
    await open(pat, title!);
    const quick = card(pat, title!).getByTestId('quick');
    await quick.getByLabel('Start time').fill(time!);
    await quick.getByLabel('Start time').blur();
    await quick.getByLabel('Who is leading?').fill(who!);
    await quick.getByLabel('Who is leading?').press('Enter');
  }
  // The first ends when the second starts: nobody has to type it.
  await expect(card(pat, 'Opening prayer')).toContainText('19:00–20:00');
  await expect(card(pat, 'Praise')).toContainText('20:00–?');
  await card(pat, 'Opening prayer').getByRole('button', { name: 'Details for Opening prayer' }).click();
  await expect(pat.getByTestId('card-page')).toContainText('20:00, when the next item starts');
  await pat.getByRole('button', { name: '← Back to planner' }).click();

  await pat.getByRole('button', { name: /^Who is coming\?/ }).click();
  await pat.getByLabel('Event').selectOption({ label: 'Night of prayer' });
  const row = (n: string) => pat.getByTestId('ask-person').filter({ hasText: n });
  await expect(row('Una Usher').getByRole('link', { name: 'Ask Una Usher on WhatsApp' })).toHaveAttribute(
    'href',
    /wa\.me\/260977123456\?text=Hello%20Una.*Praise%2C%2020%3A00/,
  );
  await expect(row('Zed Member')).toContainText('No phone number');
  await shot(pat, 'pl-7-ask');
  await pat.getByRole('button', { name: 'Ask in the app' }).click();
  await expect(pat.getByRole('status')).toContainText('1 told on their phone.', { timeout: 30_000 });
  await expect(row('Zed Member')).toContainText('Told in the app');
  await row('Una Usher').getByRole('button', { name: 'Said yes' }).click();
  await expect(row('Una Usher')).toContainText('Coming');

  // Zed's Home: the event among the programmes, and the question waiting; it opens his jobs.
  await zed.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await expect(zed.getByRole('region', { name: 'Upcoming programmes' })).toContainText('Night of prayer');
  await expect(zed.getByTestId('waiting')).toContainText('Opening prayer (Night of prayer): will you be there?');
  await shot(zed, 'pl-8-home');
  await zed.getByTestId('waiting').getByRole('button').first().click();
  await zed.getByTestId('my-job').getByRole('button', { name: 'Yes, I’ll be there' }).click();
  await expect(row('Zed Member')).toContainText('Coming', { timeout: 15_000 });
});

test('cards move up, down and into one another', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New event or project' }).click();
  const form = pat.getByTestId('start-plan');
  await form.getByLabel('Name').fill('Moving day');
  await form.getByLabel('Date').fill('2027-11-30');
  await form.getByRole('button', { name: 'Start it' }).click();
  const plan = pat.getByTestId('plan-card').filter({ hasText: 'Moving day' });
  for (const n of ['Stage', 'Lights', 'Cables']) {
    await addCard(plan, pat, n, 'General');
    await expect(plan.getByTestId('card').filter({ hasText: n })).toBeVisible();
  }
  const names = () => plan.getByTestId('card').locator('.tt').allTextContents();
  await open(pat, 'Cables');
  await pat.getByRole('button', { name: 'Move Cables' }).click();
  const move = pat.getByRole('group', { name: 'Move Cables' });
  await expect(move.getByRole('button', { name: 'Down' })).toBeDisabled();
  await move.getByRole('button', { name: 'Up' }).click();
  await expect.poll(names).toEqual(['Stage', 'Cables', 'Lights']);
  // (As a person would: the next tap comes once the first move has settled and been sent.)
  await expect(pat.getByTestId('sync-dot')).toHaveAttribute('aria-label', 'Up to date');
  await move.getByRole('button', { name: 'Up' }).click();
  await expect.poll(names, { timeout: 15_000 }).toEqual(['Cables', 'Stage', 'Lights']);
  await expect(move.getByRole('button', { name: 'Up' })).toBeDisabled();
  await shot(pat, 'pl-move');
  // Into Lights, which opens to show it there.
  await move.getByLabel('Move into another card').selectOption({ label: '\u00a0\u00a0\u00a0Lights' });
  await expect.poll(names).toEqual(['Stage', 'Lights', 'Cables']);
  await expect(card(pat, 'Lights').getByTestId('card')).toContainText('Cables');
  const saved = async () => {
    const id = (await readAll('plans')).find((p) => p.data.title === 'Moving day')!.id;
    const tasks = await readAll(`plans/${id}/tasks`);
    // (The screen shows a change at once; the church's copy has it a moment later.)
    const at = (t: string) => tasks.find((x) => x.data.title === t);
    return !!at('Cables') && !!at('Lights') && at('Cables')!.data.parentId === at('Lights')!.id;
  };
  await expect.poll(saved).toBe(true);
  // From its details, back to the top level.
  await pat.getByRole('button', { name: 'Details for Cables' }).click();
  await pat.getByTestId('card-page').getByRole('button', { name: 'Move Cables' }).click();
  await pat.getByLabel('Move into another card').selectOption('top');
  await expect(pat.getByTestId('card-page').getByRole('status')).toContainText('Moved into Moving day');
  await expect.poll(saved).toBe(false);
});
