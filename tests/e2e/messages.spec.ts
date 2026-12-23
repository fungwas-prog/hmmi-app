import { expect, test } from '@playwright/test';
import { makeAdmin, readAll, seedPeople } from './helpers';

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
  await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\/260977123456\?text=Dear%20Ann%2C%20thank%20you/);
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

  // A word the app fills in is added with a tap, and lands in the message that is sent.
  await page.getByRole('textbox', { name: 'Message' }).fill('Shalom ');
  await page.getByRole('button', { name: '+ Name' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Shalom {name}');
  await expect(page.getByTestId('msg-row').getByRole('link')).toHaveAttribute('href', /Shalom%20Cy/);
});
