import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-eli': 'Eli Elder', 'p-mo': 'Mo Member' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'eli@example.com', 'p-eli', ['elder']);
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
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
  return page;
}
async function library(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Library' }).count())
    await nav.getByRole('button', { name: 'Library' }).click();
  else await page.getByRole('navigation', { name: 'Shortcuts' }).getByRole('button', { name: 'Library' }).click();
}

test('an Elder writes a sermon with scripture; another Elder opens it; members never see it', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;
  const pat = await as(browser, base, 'pat@example.com');
  await library(pat);
  await pat.getByRole('tab', { name: '🗂 Workspace' }).click();
  await pat.getByRole('button', { name: '+ New' }).click();
  await pat.getByRole('dialog', { name: 'New document' }).getByRole('button', { name: 'Start writing' }).click();

  const title = pat.getByRole('textbox', { name: 'Title' });
  await title.fill('Make a way for me');
  const page = pat.getByRole('textbox', { name: 'Document' });
  await expect(page.getByRole('heading', { name: 'Introduction' })).toBeVisible();
  // Write under the introduction, in bold, then insert a passage from the Bible.
  await page.getByRole('heading', { name: 'Introduction' }).click();
  await pat.keyboard.press('End');
  await pat.keyboard.press('Enter');
  await pat.getByRole('button', { name: 'Bold' }).click();
  await pat.keyboard.type('God makes a way where there is none.');
  await expect(page.locator('strong', { hasText: 'God makes a way' })).toBeVisible();
  await pat.getByRole('button', { name: '📖 Insert scripture' }).click();
  const ins = pat.getByRole('dialog', { name: 'Insert scripture' });
  await ins.getByLabel('Passage').fill('Isaiah 43:19');
  await ins.getByRole('button', { name: 'Insert' }).click();
  await expect(page.locator('blockquote', { hasText: 'Isaiah 43:19 (KJV)' })).toContainText('I will do a new thing');
  await expect(page.locator('blockquote sup')).toHaveText('19');
  await expect(pat.getByRole('status').filter({ hasText: '✓ Saved' })).toBeVisible({ timeout: 15_000 });
  await pat.getByRole('button', { name: 'Save version' }).click();
  await expect(pat.getByText('Version saved.')).toBeVisible();

  // Another Elder sees it in the list, opens it and finds the scripture.
  const eli = await as(browser, base, 'eli@example.com');
  await library(eli);
  await eli.getByRole('tab', { name: '🗂 Workspace' }).click();
  await eli.getByTestId('work-doc').filter({ hasText: 'Make a way for me' }).click();
  await expect(eli.getByRole('textbox', { name: 'Document' })).toContainText('I will do a new thing');
  await expect(eli.getByText('By Pat Admin', { exact: true })).toBeVisible();
  await eli.getByRole('button', { name: 'Versions' }).click();
  await expect(eli.getByRole('dialog', { name: 'Versions' }).getByRole('listitem')).toHaveCount(1);

  // A member has no workspace.
  const mo = await as(browser, base, 'mo@example.com');
  await mo.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' }).click();
  await expect(mo.getByRole('tab', { name: '🗂 Workspace' })).toHaveCount(0);
});
