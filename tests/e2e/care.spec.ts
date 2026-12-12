import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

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
  await expect(page.getByRole('button', { name: '🙏 Ask for prayer, help or a visit' })).toBeVisible();
  return page;
}

async function ask(page: Page, kind: RegExp, text: string, confidential = false) {
  await page.getByRole('button', { name: '🙏 Ask for prayer, help or a visit' }).click();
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
