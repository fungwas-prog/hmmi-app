import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-mo': 'Mo Member', 'p-dan': 'Dan Deacon', 'p-cara': 'Cara Care' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
  await grant('pat@example.com', 'dan@example.com', 'p-dan', ['deacon']);
  await grant('pat@example.com', 'cara@example.com', 'p-cara', ['care']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  if (await nav.getByRole('button', { name: 'Care' }).count()) await nav.getByRole('button', { name: 'Care' }).click();
  else {
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Care', exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Ask for prayer, help or a visit' })).toBeVisible();
  return page;
}

async function ask(page: Page, kind: RegExp, text: string, confidential = false) {
  await page.getByRole('button', { name: 'Ask for prayer, help or a visit' }).click();
  const dlg = page.getByRole('dialog', { name: 'Ask for prayer, help or a visit' });
  await dlg.getByRole('radio', { name: kind }).check();
  await dlg.getByLabel('Details').fill(text);
  if (confidential) await dlg.getByLabel('Confidential (Elders only)').check();
  await dlg.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('my-request').filter({ hasText: text })).toContainText('Open');
}

test('a member asks; each team sees its requests, takes one and marks it done; the member sees it', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;
  const mo = await as(browser, base, 'mo@example.com');
  await ask(mo, /Help/, 'Our roof leaks');
  await ask(mo, /Prayer/, 'Healing for my mother', true);
  await ask(mo, /A visit/, 'Please visit us');

  // Deacons see help only.
  const dan = await as(browser, base, 'dan@example.com');
  const help = dan.getByTestId('care-request').filter({ hasText: 'Our roof leaks' });
  await expect(help).toContainText('Mo Member');
  await expect(dan.getByTestId('care-request')).toHaveCount(1);
  await help.getByRole('button', { name: "I'll handle it" }).click();
  await dan.getByRole('tab', { name: /In progress/ }).click();
  await help.getByLabel('What was done').fill('Fixed on Sunday');
  await help.getByRole('button', { name: 'Mark done' }).click();

  // The visitation team sees help and visits, not the confidential prayer.
  const cara = await as(browser, base, 'cara@example.com');
  await cara.getByRole('tab', { name: /All/ }).click();
  await expect(cara.getByTestId('care-request').filter({ hasText: 'Please visit us' })).toBeVisible();
  await expect(cara.getByText('Healing for my mother')).toHaveCount(0);

  // Elders see the confidential prayer.
  const pat = await as(browser, base, 'pat@example.com');
  await expect(pat.getByTestId('care-request').filter({ hasText: 'Healing for my mother' })).toContainText(
    'Confidential',
  );

  // The member sees what happened.
  const mine = mo.getByTestId('my-request').filter({ hasText: 'Our roof leaks' });
  await expect(mine).toContainText('Done');
  await expect(mine).toContainText('Fixed on Sunday');
});

test('the visitation team sees who to visit, plans a visit, and records how it went', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  // Mo asked for a visit in the test above; Cara plans it from "Who to visit".
  const cara = await as(browser, base, 'cara@example.com');
  await cara.getByRole('tab', { name: 'Visits & calls' }).click();
  const mo = cara.getByTestId('to-visit').filter({ hasText: 'Mo Member' });
  await expect(mo).toContainText('Asked for a visit');
  await mo.getByRole('button', { name: 'Plan visit / call' }).click();
  const dlg = cara.getByRole('dialog', { name: 'Plan a visit or call' });
  await dlg.getByLabel('Time').fill('15:00');
  await dlg.getByLabel('Who will go (or call)').fill('Cara and Bo');
  await dlg.getByRole('button', { name: 'Plan it' }).dispatchEvent('click');
  const visit = cara.getByTestId('visit').filter({ hasText: 'Mo Member' });
  await expect(visit).toContainText('15:00');
  await expect(visit).toContainText('Cara and Bo');
  await expect(cara.getByTestId('to-visit').filter({ hasText: 'Mo Member' })).toHaveCount(0);

  // Home reminds Cara of today's visit, and takes her to it.
  await cara.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  const remind = cara
    .getByTestId('waiting')
    .getByRole('button', { name: /Mo Member — today at 15:00 · Cara and Bo \(you\)/ });
  await remind.click();
  await expect(cara.getByRole('tab', { name: 'Visits & calls' })).toHaveAttribute('aria-selected', 'true');

  await visit.getByRole('button', { name: '✔ Done — record feedback' }).click();
  const fb = cara.getByRole('dialog', { name: /How did it go\?/ });
  await fb.getByLabel('How it went').fill('Prayed with the family');
  await fb.getByRole('button', { name: 'Save' }).dispatchEvent('click');
  await expect(cara.getByText('↳ Prayed with the family')).toBeVisible();

  // The visit request is closed with the feedback, and Mo sees it.
  const moPage = await as(browser, base, 'mo@example.com');
  const req = moPage.getByTestId('my-request').filter({ hasText: 'Please visit us' });
  await expect(req).toContainText('Done');
  await expect(req).toContainText('Prayed with the family');
});

test('a visit’s needs: money line by line to the Treasury, other things to the Deacons', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  const cara = await as(browser, base, 'cara@example.com');
  await cara.getByRole('tab', { name: 'Visits & calls' }).click();
  await cara.getByRole('button', { name: '+ Plan a visit or call' }).click();
  const dlg = cara.getByRole('dialog', { name: 'Plan a visit or call' });
  await expect(cara.locator('#visit-people option[value="Dan Deacon"]')).toHaveCount(1);
  await dlg.getByLabel('Who', { exact: true }).fill('Dan Deacon');
  await dlg.getByLabel('Why (optional)').fill('Funeral of his father');
  await dlg.getByRole('button', { name: '+ Transport' }).click();
  await dlg.getByLabel('Amount (K)').fill('150');
  await dlg.getByRole('button', { name: '+ Another line' }).click();
  const second = dlg.getByTestId('money-line').nth(1);
  await second.getByLabel('Money for').selectOption('Funeral contribution');
  await second.getByLabel('Amount (K)').fill('500');
  await dlg.getByRole('button', { name: '+ Another line' }).click();
  const third = dlg.getByTestId('money-line').nth(2);
  await third.getByLabel('Amount (K)').fill('200');
  await dlg.getByRole('button', { name: 'Plan it' }).dispatchEvent('click');
  await expect(dlg.getByRole('alert')).toHaveText('Say what “Other” is for');
  await third.getByLabel('What it is for').fill('Food hamper');
  await expect(dlg.getByTestId('money-total')).toHaveText('Total K 850.00');
  await dlg.getByLabel(/Things to take or arrange/).fill('Mealie meal and 20 chairs');
  await dlg.getByRole('button', { name: 'Plan it' }).dispatchEvent('click');

  const visit = cara.getByTestId('visit').filter({ hasText: 'Dan Deacon' });
  await expect(visit.getByTestId('visit-money')).toContainText(
    'Transport K 150.00 · Funeral contribution K 500.00 · Food hamper K 200.00 · total K 850.00',
  );
  await expect(visit.getByTestId('visit-needs')).toHaveText('Deacons: Mealie meal and 20 chairs');

  // The Treasury has one request, line by line; the Deacons have the rest.
  await expect
    .poll(async () =>
      (await readAll('expenseRequests'))
        .filter((r) => r.data.department === 'Care')
        .map((r) => [r.data.amount, r.data.purpose]),
    )
    .toEqual([
      [850, 'Care visit to Dan Deacon: Transport K 150.00; Funeral contribution K 500.00; Food hamper K 200.00'],
    ]);
  const dan = await as(browser, base, 'dan@example.com');
  await expect(dan.getByTestId('care-request').filter({ hasText: 'Mealie meal and 20 chairs' })).toBeVisible();
});
