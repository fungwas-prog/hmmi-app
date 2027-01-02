import { expect, test } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

const DAY = '2026-12-05';
const SVC = `${DAY}~sabbath-service`;
const att = (personId: string, state: string) => ({
  serviceId: SVC,
  serviceDate: DAY,
  meeting: 'Sabbath Service',
  personId,
  state,
});

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin' },
    {
      'people/p-ann': { name: 'Ann Banda', kind: 'visitor', status: 'active', phone: '0977 123456' },
      'people/p-bo': { name: 'Bo Phiri', kind: 'member', status: 'active', phone: '0966 111222' },
      'people/p-cy': { name: 'Cy Zulu', kind: 'member', status: 'active', phone: '0955 333444' },
      'people/p-dee': { name: 'Dee Mwale', kind: 'member', status: 'active', phone: null },
      [`attendance/${SVC}_p-ann`]: att('p-ann', 'present'),
      [`attendance/${SVC}_p-bo`]: att('p-bo', 'away'),
      'activities/plan-o1': {
        name: 'Overnight Prayer',
        slug: 'plan-o1',
        date: '2026-12-03',
        startTime: '19:00',
        endTime: '05:00',
        planId: 'o1',
      },
      'attendance/2026-12-03~plan-o1_p-cy': {
        serviceId: '2026-12-03~plan-o1',
        serviceDate: '2026-12-03',
        meeting: 'Overnight Prayer',
        personId: 'p-cy',
        state: 'present',
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

test('an Elder thanks those who came and checks on members who missed, on WhatsApp', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  // It opens on the last service with attendance.
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(DAY);
  await expect(page.getByRole('combobox', { name: 'Service' })).toHaveValue('sabbath-service');

  const ann = page.getByTestId('msg-row').filter({ hasText: 'Ann Banda' });
  await expect(page.getByTestId('msg-row')).toHaveCount(1);
  const link = ann.getByRole('link', { name: 'WhatsApp ↗' });
  // The message is fitted to her: a visitor here for the first time is welcomed as one.
  await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/260977123456\?text=Dear%20Ann%2C%20/);
  await expect(link).toHaveAttribute('href', /for%20the%20first%20time/);
  await expect(ann.getByTestId('msg-why')).toHaveText('First visit');
  await expect(page.getByTestId('msg-sample').first()).toContainText('Dear Ann,');
  // WhatsApp opens in a new tab; the app records that it was sent.
  const popup = page.waitForEvent('popup');
  await link.click();
  await (await popup).close();
  await expect(ann.getByRole('link', { name: '✓ WhatsApp' })).toBeVisible();
  await expect.poll(async () => (await readAll('messageLog')).map((d) => d.id)).toEqual([`${SVC}_p-ann_whatsapp`]);

  // Members who missed: Bo was marked away (excused), so Cy, Dee and Pat; Dee has no phone.
  await page.getByRole('tab', { name: 'Check on members who missed' }).click();
  await expect(page.getByTestId('msg-row')).toHaveText([/Cy Zulu/, /Dee Mwale/, /Pat Admin/]);
  await expect(page.getByTestId('msg-row').filter({ hasText: 'Cy Zulu' }).getByRole('link')).toHaveAttribute(
    'href',
    /Dear%20Cy%2C%20we%20missed%20you/,
  );
  await expect(page.getByTestId('msg-row').filter({ hasText: 'Dee Mwale' }).getByRole('link')).toHaveCount(0);
  await expect(page.getByTestId('msg-row').filter({ hasText: 'Dee Mwale' })).toContainText('No phone on record');

  // A programme with its own attendance: thanked by its own name.
  await page.getByRole('tab', { name: 'Thank those who came' }).click();
  await page.getByLabel('Date', { exact: true }).fill('2026-12-03');
  await expect(page.getByRole('combobox', { name: 'Service' })).toHaveValue('plan-o1');
  await expect(page.getByTestId('msg-row')).toHaveText([/Cy Zulu/]);
  await expect(page.getByTestId('msg-row').getByRole('link')).toHaveAttribute('href', /Overnight%20Prayer/);
  // …and as what it was: a night of prayer.
  await expect(page.getByTestId('msg-row').getByRole('link')).toHaveAttribute('href', /through%20the%20night/);
  // One's own wording instead: the fitting is switched off.
  await page.getByLabel('Fit each message to the person and the gathering').uncheck();

  // A word the app fills in is added with a tap, and lands in the message that is sent.
  await page.getByRole('textbox', { name: 'Message' }).fill('Shalom ');
  await page.getByRole('button', { name: '+ Name' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Shalom {name}');
  await expect(page.getByTestId('msg-row').getByRole('link')).toHaveAttribute('href', /Shalom%20Cy/);
});

test('for a time an Admin sets, ushers too thank those who came, and nothing more', async ({ page, browser }, info) => {
  const signIn = async (p: typeof page, email: string) => {
    await p.goto('/');
    await p.waitForFunction(() => '__hmmiTestSignIn' in window);
    await p.evaluate(
      (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
      email,
    );
    await expect(p.getByRole('navigation', { name: 'Main' })).toBeVisible();
  };
  await grant('pat@example.com', 'uma@example.com', 'p-bo', ['usher']);
  const uma = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(uma, 'uma@example.com');
  // Off: an usher has no Messages.
  await uma.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(uma.getByRole('button', { name: 'Messages', exact: true })).toHaveCount(0);

  // The Admin lets them in, until a date.
  await signIn(page, 'pat@example.com');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const box = page.getByTestId('usher-messages');
  await expect(box).toContainText('Only Elders send messages');
  await box.getByRole('button', { name: 'Let ushers send them' }).click();
  await expect(box).toContainText('Ushers can send thank-you messages until');

  // It appears for the usher without signing in again: only "Thank those who came".
  await expect(uma.getByRole('button', { name: 'Messages', exact: true })).toBeVisible({ timeout: 20_000 });
  await uma.getByRole('button', { name: 'Messages', exact: true }).click();
  await expect(uma.getByRole('tab', { name: 'Thank those who came' })).toBeVisible();
  await expect(uma.getByRole('tab', { name: 'Check on members who missed' })).toHaveCount(0);
  await expect(uma.getByRole('tab', { name: /Birthdays/ })).toHaveCount(0);
  await uma.getByLabel('Date', { exact: true }).fill('2026-12-03');
  const cy = uma.getByTestId('msg-row').filter({ hasText: 'Cy Zulu' });
  const popup = uma.waitForEvent('popup');
  await cy.getByRole('link', { name: 'WhatsApp ↗' }).click();
  await (await popup).close();
  await expect(cy.getByRole('link', { name: '✓ WhatsApp' })).toBeVisible();
  await expect
    .poll(async () => (await readAll('messageLog')).map((d) => d.id), { timeout: 20_000 })
    .toContain('2026-12-03~plan-o1_p-cy_whatsapp');

  // Stopped: Messages goes from the usher's app.
  await box.getByRole('button', { name: 'Stop now' }).click();
  await expect(box).toContainText('Only Elders send messages');
  await uma.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(uma.getByRole('button', { name: 'Messages', exact: true })).toHaveCount(0, { timeout: 20_000 });
});
