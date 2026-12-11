import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-ann': 'Ann Phiri', 'p-bob': 'Bob Banda' });
  await makeAdmin('pat@example.com', 'p-admin');
});

async function testSignIn(page: Page, email: string) {
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
}

test('the sign-in page is readable and zoomable', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(await page.locator('html').getAttribute('lang')).toBe('en');
  const viewport = await page.locator('meta[name=viewport]').getAttribute('content');
  expect(viewport).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\D|$)/);
  const box = await page.getByRole('button', { name: 'Sign in with Google' }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test('a new account waits for linking, then gets its tabs without signing in again', async ({ page }) => {
  await page.goto('/');
  await testSignIn(page, 'ann@example.com');
  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();

  await grant('pat@example.com', 'ann@example.com', 'p-ann', ['usher']);

  // The app sees the role change and refreshes its token by itself.
  await expect(page.getByTestId('roles')).toHaveText('Member, Usher', { timeout: 15_000 });
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('button')).toHaveText(['Home', 'Check-In', 'Register', 'People', 'Hymns', 'More']);
});

/** Counts documents in Firestore's local cache on the phone. */
function cachedDocs(page: Page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name!).filter((n) => n.includes('firestore'));
    const counts = await Promise.all(
      names.map(
        (name) =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open(name);
            req.onsuccess = () => {
              const db = req.result;
              const store = [...db.objectStoreNames].find((s) => s.startsWith('remoteDocuments'));
              if (!store) return (db.close(), resolve(0));
              const count = db.transaction(store).objectStore(store).count();
              count.onsuccess = () => (db.close(), resolve(count.result));
            };
            req.onerror = () => resolve(0);
          }),
      ),
    );
    return counts.reduce((a, b) => a + b, 0);
  });
}

test('an account linked the moment it signs in still gets its roles without reloading', async ({ page }) => {
  await page.goto('/');
  await testSignIn(page, 'bob@example.com');
  // No waiting for "Almost there": link at once, racing the app's watch on its account.
  await grant('pat@example.com', 'bob@example.com', 'p-bob', ['usher']);
  await expect(page.getByTestId('roles')).toHaveText('Member, Usher', { timeout: 20_000 });
});

test('sign-out removes the church data from the phone', async ({ page }) => {
  await page.goto('/');
  await testSignIn(page, 'ann@example.com');
  await expect(page.getByTestId('roles')).toBeVisible();
  // The account document is cached on the phone once the app has watched it.
  await expect.poll(() => cachedDocs(page), { timeout: 10_000 }).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: /Sign out and remove my data/ }).click();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();

  // Only Firestore's own tab-coordination keys for the new, empty session may exist.
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => !/^firestore_(clients|online_state|sequence_number|targets)_/.test(k))).toEqual([]);
  expect(await cachedDocs(page)).toBe(0);
});

test('the app opens with no network once installed', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await context.setOffline(false);
});
