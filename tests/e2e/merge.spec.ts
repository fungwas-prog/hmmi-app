import { expect, test } from '@playwright/test';
import { makeAdmin, readAll, seedPeople } from './helpers';
import { addDays, churchDate } from '../../shared/attendance';

const lastWeek = addDays(churchDate(Date.now()), -7);
const svc = `${lastWeek}~test-meeting`;

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', p1: 'Joseph Mwale' },
    {
      'people/v1': { name: 'Chipo Banda', kind: 'visitor', familyId: null, phone: '0977000111' },
      'people/v2': { name: 'Chipo B.', kind: 'visitor', familyId: null, phone: '+260977000111', gender: 'Female' },
      'people/v2/private/profile': { email: 'chipo@example.com', comingFrom: 'Kabwe' },
      [`attendance/${svc}_v2`]: {
        serviceId: svc,
        serviceDate: lastWeek,
        meeting: 'Test Meeting',
        personId: 'v2',
        state: 'present',
        reason: null,
        note: null,
        by: 'seed',
        tapAt: new Date(),
        updatedAt: new Date(),
      },
      'people/m1': { name: 'Grace Phiri', kind: 'member', familyId: null, phone: null },
      'people/v3': { name: 'Grace Phiri', kind: 'visitor', familyId: null, phone: null },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
});

test('an Elder merges a duplicate visitor and keeps two different people apart', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'People' }).click();
  await page.getByRole('button', { name: /Possible duplicates \(2\)/ }).click();

  const d = page.getByRole('dialog');
  const chipo = d.getByTestId('dup-pair').filter({ hasText: 'Same phone number' });
  await expect(chipo).toContainText('Chipo Banda');
  await chipo.getByRole('button', { name: 'Merge…' }).click();
  await d.getByLabel(/Chipo Banda/).check();
  await d.getByRole('button', { name: 'Merge into Chipo Banda' }).click();
  await expect(d.getByRole('status')).toContainText('Chipo B. merged into Chipo Banda: 1 attendance record copied');

  const grace = d.getByTestId('dup-pair').filter({ hasText: 'Same name' });
  await grace.getByRole('button', { name: 'Not the same person' }).click();
  await expect(d.getByText('No possible duplicates left to review.')).toBeVisible();
  await d.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByTestId('person-row').filter({ hasText: 'Chipo B.' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Possible duplicates/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 15_000,
  });

  const people = Object.fromEntries((await readAll('people')).map((p) => [p.id, p.data]));
  expect(people.v2.mergedInto).toBe('v1');
  expect(people.v1).toMatchObject({ phone: '0977000111', gender: 'Female' });
  const [profile] = await readAll('people/v1/private');
  expect(profile.data).toMatchObject({ email: 'chipo@example.com', comingFrom: 'Kabwe' });
  const marks = (await readAll('attendance')).map((a) => a.id);
  expect(marks).toContain(`${svc}_v1`);
  expect((await readAll('mergeDismissed')).map((x) => x.id)).toEqual(['m1__v3']);
});
