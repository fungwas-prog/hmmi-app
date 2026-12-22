import { expect, test } from '@playwright/test';
import { addDays, churchDate } from '../../shared/attendance';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

const today = churchDate(Date.now());

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher', 'p-mary': 'Mary Chiyesu', 'p-bo': 'Bo Banda' },
    {
      'departments/DPT-3': { name: 'Finance' },
      'departments/DPT-8': { name: 'Ushers' },
      'departments/DPT-11': { name: 'Choir' },
      'roster/ROS-1': { personId: 'p-uma', deptId: 'DPT-8', role: 'Chair', active: true, start: null, end: null },
      'roster/ROS-2': { personId: 'p-mary', deptId: 'DPT-3', role: 'Member', active: true, start: null, end: null },
      'roster/ROS-3': {
        personId: 'p-bo',
        deptId: 'DPT-11',
        role: 'Secretary',
        active: true,
        start: null,
        end: addDays(today, 10),
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
});

test('Elders see who serves where, which app access is missing, add, end and remove roles', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Roles', exact: true }).click();

  const mary = page.getByTestId('roster-entry').filter({ hasText: 'Mary Chiyesu' });
  await expect(mary).toContainText('No Treasurer access in the app yet');
  // Give it right here: her email and the Treasurer role are filled in.
  await mary.getByRole('button', { name: 'Give Treasurer access' }).click();
  const acc = page.getByRole('dialog', { name: 'App access · Mary Chiyesu' });
  await expect(acc.getByLabel('Treasurer')).toBeChecked();
  await acc.getByLabel('Google email').fill('mary@example.com');
  await acc.getByRole('button', { name: 'Give app access' }).click();
  await expect(acc.getByTestId('access-state')).toHaveText('Ready: applies when mary@example.com first signs in');
  await acc.getByRole('button', { name: 'Done' }).click();
  await expect(mary).not.toContainText('No Treasurer access');
  await expect(page.getByTestId('roster-entry').filter({ hasText: 'Uma Usher' })).not.toContainText('No Usher access');
  await page.getByRole('tab', { name: 'Ending soon (1)' }).click();
  await expect(page.getByTestId('roster-entry')).toContainText('Bo Banda · Secretary · Choir');

  await page.getByRole('tab', { name: 'By department' }).click();
  await page.getByRole('button', { name: '+ Add a role' }).click();
  const dlg = page.getByRole('dialog', { name: 'Add a role' });
  await dlg.getByLabel('Person').fill('Bo Banda');
  await dlg.getByRole('combobox', { name: 'Department' }).selectOption({ label: 'Finance' });
  await dlg.getByRole('combobox', { name: 'Role' }).selectOption('Treasurer');
  await dlg.getByRole('button', { name: 'Save' }).dispatchEvent('click');
  await expect(
    page.getByRole('region', { name: 'Finance' }).getByTestId('roster-entry').filter({ hasText: 'Bo Banda' }),
  ).toContainText('Treasurer');

  await page.getByRole('region', { name: 'Choir' }).getByRole('button', { name: 'End' }).click();
  await page.getByRole('region', { name: 'Choir' }).getByRole('button', { name: 'Sure? End today' }).click();
  await expect(page.getByRole('region', { name: 'Choir' })).toHaveCount(0);
  await page.getByLabel('Show ended roles').check();
  await expect(page.getByRole('region', { name: 'Choir' }).getByTestId('roster-entry')).toContainText('Ended');

  await mary.getByRole('button', { name: 'Remove (entered by mistake)' }).click();
  await mary.getByRole('button', { name: 'Remove (entered by mistake)' }).click();
  await expect(page.getByTestId('roster-entry').filter({ hasText: 'Mary Chiyesu' })).toHaveCount(0);
  await expect
    .poll(async () => (await readAll('roster')).map((d) => d.id).sort())
    .toEqual(expect.arrayContaining(['ROS-1', 'ROS-3']));
  expect((await readAll('roster')).some((d) => d.id === 'ROS-2')).toBe(false);
});
