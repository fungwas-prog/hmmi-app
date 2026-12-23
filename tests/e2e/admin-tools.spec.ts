import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-una': 'Una Usher' },
    {
      'people/p-ivy': { name: 'Ivy Phiri', kind: 'member', status: 'active', phone: '0977 123456' },
      'pendingAccess/ivy@example.com': { personId: 'p-ivy', familyId: null, roles: ['member'] },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'una@example.com', 'p-una', ['usher']);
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

async function openAdmin(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Admin' }).count())
    await nav.getByRole('button', { name: 'Admin' }).click();
  else {
    await nav.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Admin' }).click();
  }
}

test('an Admin views the app as an usher, reads the error log and signs out a lost phone', async ({
  browser,
}, info) => {
  const base = info.project.use.baseURL;
  const una = await as(browser, base, 'una@example.com');
  // A problem on Una's phone is reported to the error log.
  await una.evaluate(() => setTimeout(() => Promise.reject(new Error('Something broke on Una’s phone'))));

  const pat = await as(browser, base, 'pat@example.com');
  await openAdmin(pat);
  await pat.getByRole('tab', { name: /Checks/ }).click();
  await expect(pat.getByRole('region', { name: /Error log/ })).toContainText('Something broke on Una’s phone');
  await pat.getByRole('tab', { name: 'Access' }).click();

  // View as an usher: their tabs, no Admin; then back.
  await pat.getByRole('region', { name: 'View as' }).getByRole('button', { name: 'Usher' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Viewing as Usher' })).toBeVisible();
  const nav = pat.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('button', { name: 'Check-In' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Admin' })).toHaveCount(0);
  await pat.getByRole('button', { name: 'Stop' }).click();
  await expect(pat.getByRole('region', { name: 'View as' })).toBeVisible();

  // Una's phone is lost: sign her out everywhere; her phone wipes and shows sign-in.
  const row = pat.getByRole('row').filter({ hasText: 'Una Usher' });
  await row.getByRole('button', { name: 'Sign out phones' }).click();
  await row.getByRole('button', { name: 'Sure? Sign out' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Una Usher is signed out on every phone' })).toBeVisible();
  await expect(una.getByText('This account was signed out on all phones.')).toBeVisible({ timeout: 15_000 });
});

test('on the test copy an Admin signs in as someone else to see the app as they do', async ({ browser }, info) => {
  const base = info.project.use.baseURL;
  await as(browser, base, 'una@example.com').then((p) => p.context().close());
  const pat = await as(browser, base, 'pat@example.com');
  await openAdmin(pat);
  const row = pat.getByRole('row').filter({ hasText: 'Una Usher' });
  await row.getByRole('button', { name: 'Sign in as' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Signed in as Una Usher for testing' })).toBeVisible({
    timeout: 20_000,
  });
  const nav = pat.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('button', { name: 'Check-In' })).toBeVisible();
  await expect(pat.getByRole('button', { name: 'Admin' })).toHaveCount(0);
  const log = await readAll('impersonations');
  expect(log.at(-1)!.data).toMatchObject({ email: 'una@example.com' });
});

test('an Admin invites someone who has not signed in yet, on WhatsApp', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openAdmin(pat);
  await expect(pat.getByTestId('waiting-count')).toContainText('1 person has not signed in yet');
  const invite = pat.getByRole('link', { name: 'Invite' });
  await expect(invite).toHaveAttribute('href', /^https:\/\/wa\.me\/260977123456\?text=Dear%20Ivy.*ivy%40example\.com/);
  // On a phone every button is in view, with nothing to scroll sideways.
  const box = (await invite.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(pat.viewportSize()!.width);
});
