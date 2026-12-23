import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, readAll, seedPeople } from './helpers';

// More of the Planner: saying yes or no to a job, "I'm stuck", a list inside a card, the
// budget on one page, checking on jobs, and an event copied for next time with what was learned.
test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-bw': 'Bwalya Member', 'p-cy': 'Cy Member' },
    {
      'people/p-bw': { name: 'Bwalya Member', kind: 'member', familyId: null, phone: '0977123456' },
      'plans/ov': {
        title: 'Overnight',
        kind: 'event',
        status: 'planning',
        date: '2027-12-31',
        open: false,
        members: {
          'p-bw': { name: 'Bwalya Member', role: 'Helper', rights: [] },
          'p-cy': { name: 'Cy Member', role: 'Helper', rights: [] },
        },
        memberIds: ['p-bw', 'p-cy'],
      },
      'plans/ov/tasks/sound': {
        title: 'Sound',
        type: 'general',
        order: 10,
        done: false,
        whoIds: ['p-bw'],
        due: '2027-12-20',
        d: { askFirst: true },
      },
      'plans/ov/tasks/genset': {
        title: 'Genset',
        type: 'general',
        order: 20,
        done: false,
        budget: 300,
        spent: 100,
        d: { cost: 300 },
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'bw@example.com', 'p-bw', ['member']);
  await grant('pat@example.com', 'cy@example.com', 'p-cy', ['member']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await openTab(page, 'Planner');
  return page;
}
const option = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Options/ }).click();
  await page.getByRole('button', { name }).click();
};

test('a job is accepted, then said to be stuck; its keeper sees it and checks on jobs', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const bw = await as(browser, base, 'bw@example.com');
  const job = bw.getByTestId('my-job').filter({ hasText: 'Sound' });
  await expect(job.getByRole('group', { name: /Can you take this on\?/ })).toBeVisible();
  await job.getByRole('button', { name: 'Yes, I’ll do it' }).click();
  await expect(job.getByRole('group', { name: /Can you take this on\?/ })).toHaveCount(0);

  await job.locator('summary', { hasText: 'More' }).click();
  await job.getByRole('button', { name: 'I’m stuck: Sound' }).click();
  await job.getByLabel('What is in the way of Sound').fill('No mixer yet');
  await job.getByLabel('What is in the way of Sound').blur();

  const pat = await as(browser, base, 'pat@example.com');
  await expect(pat.getByTestId('card').filter({ hasText: 'Sound' })).toContainText('Stuck', { timeout: 15_000 });
  await pat.getByRole('button', { name: /^To sort out/ }).click();
  await pat.getByRole('button', { name: '1 is stuck' }).click();
  await expect(pat.getByTestId('stuck')).toContainText('Stuck: No mixer yet');
  await pat.getByRole('button', { name: '← Back to planner' }).click();

  // One message to each person with jobs still to do.
  await option(pat, 'Check on jobs ›');
  const who = pat.getByTestId('check-person').filter({ hasText: 'Bwalya Member' });
  await expect(who).toContainText('Sound');
  await expect(who).toContainText('stuck');
  const href = await who.getByRole('link', { name: /Ask Bwalya Member how it is going/ }).getAttribute('href');
  expect(decodeURIComponent(href!)).toContain('Hello Bwalya. A quick check on your job for Overnight');
  expect(decodeURIComponent(href!)).toContain('Please reply “On track”, or “Stuck”');
  await pat.getByRole('button', { name: '← Back to planner' }).click();

  // Sorted by whoever keeps the plan.
  await pat.getByRole('button', { name: /^To sort out/ }).click();
  await pat.getByRole('button', { name: 'Sorted: not stuck any more' }).click();
  await expect(job.getByText('You said this is stuck.')).toHaveCount(0, { timeout: 15_000 });
});

test('a list inside a card, ticked by the person who has it', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  const sound = pat
    .getByTestId('plan-card')
    .filter({ hasText: '31 Dec 2027' })
    .getByTestId('card')
    .filter({ hasText: 'Sound' })
    .first();
  await sound.getByRole('button', { name: /^Sound/ }).click();
  await sound.getByRole('button', { name: 'Details for Sound' }).click();
  const page = pat.getByTestId('card-page');
  await page.locator('summary', { hasText: /^\s*List/ }).click();
  await page.getByLabel('Add to the list of Sound').fill('Mixer, Two microphones, Extension cable');
  await page.getByLabel('Add to the list of Sound').press('Enter');
  await expect(page.getByTestId('checklist').getByRole('checkbox')).toHaveCount(3);

  const bw = await as(browser, base, 'bw@example.com');
  const job = bw.getByTestId('my-job').filter({ hasText: 'Sound' });
  await job.getByRole('checkbox', { name: 'Mixer' }).check();
  await expect(page.locator('summary', { hasText: '1 of 3 ticked' })).toBeVisible({ timeout: 15_000 });
});

test('the budget on one page; a review, and the event copied for next year', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await option(pat, 'Budget ›');
  await expect(pat.getByTestId('budget-total')).toContainText('K300');
  const row = pat.getByTestId('budget').getByRole('row', { name: /Genset/ });
  await expect(row).toContainText('K300');
  await expect(row).toContainText('K100');
  await expect(row).toContainText('K200');
  await pat.getByRole('button', { name: '← Back to planner' }).click();

  await pat
    .getByRole('button', { name: /^Details/ })
    .first()
    .click();
  const plan = pat.getByTestId('plan-page');
  await plan.locator('summary', { hasText: 'what did we learn?' }).click();
  await plan.getByLabel('What worked well?').fill('Starting on time');
  await plan.getByLabel('What worked well?').blur();
  await expect(plan.locator('summary', { hasText: 'written' })).toBeVisible();

  await plan.locator('summary', { hasText: 'Use this again' }).click();
  await plan.getByLabel('Name of the new event').fill('Overnight 2028');
  await plan.getByLabel('Its date').fill('2028-12-30');
  await plan.getByRole('button', { name: 'Copy as a new event' }).click();
  await expect(plan.getByRole('status')).toContainText('“Overnight 2028” is now in the Planner');

  // The copy: the same cards, nothing paid, dates moved by as many days, the lesson kept.
  await expect
    .poll(async () => {
      const made = (await readAll('plans')).find((p) => p.data.title === 'Overnight 2028');
      if (!made) return null;
      const tasks = (await readAll(`plans/${made.id}/tasks`)).map((t) => t.data as Record<string, unknown>);
      const of = (title: string) => tasks.find((t) => t.title === title);
      return [
        made.data.date,
        tasks.length,
        of('Sound')?.due,
        of('Genset')?.budget,
        of('Genset')?.spent ?? null,
        (of('Review: what we learned')?.d as Record<string, unknown>)?.last,
      ];
    })
    .toEqual(['2028-12-30', 3, '2028-12-19', 300, null, true]);
});

test('a card asks for more people and someone takes a place; away dates reach whoever plans', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  const sound = pat
    .getByTestId('plan-card')
    .filter({ hasText: '31 Dec 2027' })
    .getByTestId('card')
    .filter({ hasText: 'Sound' })
    .first();
  await sound.getByRole('button', { name: /^Sound/ }).click();
  await sound.getByRole('button', { name: 'Details for Sound' }).click();
  const page = pat.getByTestId('card-page');
  await page.getByLabel('People needed in all (optional)').fill('2');
  await page.getByLabel('People needed in all (optional)').blur();
  await expect(page).toContainText('1 place is open');
  const share = await page.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href');
  expect(decodeURIComponent(share!)).toContain('We need 1 more person for Sound at Overnight');

  // Someone on the event who is not on that card sees it under Help wanted, and takes the place.
  const cy = await as(browser, base, 'cy@example.com');
  const want = cy.getByTestId('wanted').filter({ hasText: 'Sound' });
  await expect(want).toContainText('1 place open');
  await want.getByRole('button', { name: 'Take a place: Sound' }).click();
  await expect(cy.getByRole('status').filter({ hasText: 'You are down for Sound' })).toBeVisible();
  await expect(cy.getByTestId('my-job').filter({ hasText: 'Sound' })).toBeVisible({ timeout: 15_000 });
  await expect(cy.getByTestId('wanted')).toHaveCount(0);
  // She gives the place back (asked once more), and takes it again.
  const hers = cy.getByTestId('my-job').filter({ hasText: 'Sound' });
  await hers.locator('summary', { hasText: 'More' }).click();
  await hers.getByRole('button', { name: 'Give up my place: Sound' }).click();
  await hers.getByRole('button', { name: 'Sure? Give up my place' }).click();
  await expect(want).toContainText('1 place open', { timeout: 15_000 });
  await want.getByRole('button', { name: 'Take a place: Sound' }).click();
  await expect(cy.getByTestId('my-job').filter({ hasText: 'Sound' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('card-person').filter({ hasText: 'Cy Member' })).toContainText('Helping', {
    timeout: 15_000,
  });

  // Away over the event: whoever plans it is told on the event's page.
  await cy.getByTestId('away').locator('summary').click();
  await cy.getByLabel('First day away').fill('2027-12-28');
  await cy.getByLabel('Last day away').fill('2028-01-03');
  await cy.getByTestId('away').getByRole('button', { name: 'Save' }).click();
  await expect(cy.getByTestId('away-time')).toContainText('Away 28 Dec to 3 Jan');
  // A second trip is kept beside the first.
  await cy.getByLabel('First day away').fill('2028-02-10');
  await cy.getByLabel('Last day away').fill('2028-02-12');
  await cy.getByTestId('away').getByRole('button', { name: 'Add another time away' }).click();
  await expect(cy.getByTestId('away-time')).toHaveCount(2);
  await expect(page.getByTestId('card-person').filter({ hasText: 'Cy Member' })).toContainText('Away on the day', {
    timeout: 15_000,
  });
  await pat.getByRole('button', { name: '← Back to planner' }).click();
  await pat
    .getByRole('button', { name: /^Details/ })
    .first()
    .click();
  await expect(pat.getByTestId('away-on-day')).toContainText('Cy Member has said they are away on the day');
});

test('to sort out: an item takes more than one person, there and then', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await pat.getByRole('button', { name: /^To sort out/ }).click();
  await pat.getByRole('button', { name: /need(s)? someone$/ }).click();
  // (The first event's, not its copy for next year.)
  const row = pat.getByTestId('sort-out').filter({ hasText: 'Genset' }).filter({ hasNotText: '2028' });
  const box = row.getByRole('combobox');
  await box.fill('Bwalya Member');
  await box.press('Enter');
  // It stays where it is, with the box ready for the next name.
  await expect(row).toContainText('Sorted');
  await expect(row.getByText('Add another person (optional)')).toBeVisible();
  await box.fill('Cy Member');
  await box.press('Enter');
  await expect(row.getByTestId('quick-people')).toContainText('Bwalya Member (responsible)');
  await expect(row.getByTestId('quick-people')).toContainText('Cy Member');
  await expect
    .poll(async () => {
      const t = (await readAll('plans/ov/tasks')).find((x) => x.data.title === 'Genset');
      return (t?.data.whoIds as string[] | undefined) ?? [];
    })
    .toEqual(['p-bw', 'p-cy']);
  // One taken off again.
  await row.getByRole('button', { name: 'Take Cy Member off Genset' }).click();
  await expect(row.getByTestId('quick-people')).not.toContainText('Cy Member');
});
