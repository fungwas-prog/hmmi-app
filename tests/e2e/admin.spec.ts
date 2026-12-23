import { expect, test } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
});

test('an Admin sees who has access and edits the meetings list', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();

  await expect(page.getByRole('row', { name: /Pat Admin/ })).toContainText('Admin');
  await expect(page.getByRole('row', { name: /Uma Usher/ })).toContainText('Usher');

  // A new Saturday meeting, and the midweek service hidden.
  await page.getByRole('tab', { name: 'Meetings' }).click();
  await page.getByRole('button', { name: '+ Add meeting' }).click();
  await page.getByRole('textbox', { name: 'Meeting name' }).fill('Youth Meeting');
  await page.getByRole('group', { name: 'Days for Youth Meeting' }).getByRole('button', { name: 'Sat' }).click();
  await page
    .getByTestId('meeting')
    .filter({ hasText: 'Midweek Service' })
    .getByRole('checkbox', { name: 'Hidden' })
    .check();
  await page.getByRole('button', { name: 'Save meetings' }).click();
  await expect(page.getByRole('status')).toHaveText('Meetings saved');

  await expect
    .poll(async () => {
      const cfg = (await readAll('config')).find((d) => d.id === 'meetings')?.data as
        { meetings: { slug: string; days: number[]; hidden?: boolean }[] } | undefined;
      return cfg?.meetings.map((m) => `${m.slug}:${m.days.join('')}${m.hidden ? ':hidden' : ''}`);
    })
    .toEqual(['sabbath-service:6', 'midweek-service:3:hidden', 'holy-communion:6', 'youth-meeting:6']);

  // A saved meeting is renamed (a spelling put right): it keeps its id, so its attendance stays with it.
  await page.getByRole('button', { name: 'Rename Youth Meeting' }).click();
  await page.getByRole('textbox', { name: 'Meeting name' }).fill('Youth Fellowship');
  await page.getByRole('button', { name: 'Save meetings' }).click();
  await expect
    .poll(async () => {
      const cfg = (await readAll('config')).find((d) => d.id === 'meetings')?.data as
        { meetings: { slug: string; name: string }[] } | undefined;
      return cfg?.meetings.find((m) => m.slug === 'youth-meeting')?.name;
    })
    .toBe('Youth Fellowship');
});
