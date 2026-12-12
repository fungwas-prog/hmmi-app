import { expect, test, type Page } from '@playwright/test';
import { addDays, churchDate } from '../../shared/attendance';
import { grant, makeAdmin, seedPeople } from './helpers';

const today = churchDate(Date.now());

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-uma': 'Uma Usher', 'p-mo': 'Mo Member' },
    {
      [`serviceNotes/${addDays(today, -3)}~sabbath-service`]: {
        date: addDays(today, -3),
        service: 'Sabbath Service',
        sermonTitle: 'Always be happy in the house of the Lord',
        preacher: 'Prophet Malumo',
        readings: 'Psalms 23:6',
        prayerPoints: '• Lord we thank you • Give us grace',
        leadersOnly: false,
      },
      [`serviceNotes/${addDays(today, -1)}~church-board`]: {
        date: addDays(today, -1),
        service: 'Church Board',
        sermonTitle: 'Budget for next year',
        leadersOnly: true,
      },
      'events/ev1': { title: 'Prayer & Fasting', date: addDays(today, 5), startTime: '06:00', location: 'Mukuba' },
      'events/ev-old': { title: 'Old event', date: addDays(today, -30) },
      'announcements/AN-1': {
        title: 'Women monthly meeting',
        status: 'published',
        showFrom: today,
        showUntil: addDays(today, 7),
      },
      'announcements/AN-2': { title: 'Draft notice', status: 'draft' },
      'departments/DPT-9': { name: 'Ushers' },
      'roster/ROS-1': { personId: 'p-uma', deptId: 'DPT-9', role: 'Chair', active: true },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
});

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
}

test('Home shows the week: service notes, announcements, programmes and where you serve', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Uma');
  // Leaders see the latest notes of each service this week, leaders-only ones included.
  await expect(page.getByText('“Budget for next year”')).toBeVisible();
  await expect(page.getByText('“Always be happy in the house of the Lord”')).toBeVisible();
  await expect(page.getByText('Women monthly meeting')).toBeVisible();
  await expect(page.getByText('Draft notice')).toHaveCount(0);
  await expect(page.getByText('Prayer & Fasting')).toBeVisible();
  await expect(page.getByText('Old event')).toHaveCount(0);
  await expect(page.getByText('Chair · Ushers')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Shortcuts' })
    .getByRole('button', { name: /Check-In/ })
    .click();
  await expect(page.getByRole('button', { name: '+ Member / Visitor' })).toBeVisible();
});

test('members do not see leaders-only notes', async ({ page }) => {
  await signIn(page, 'mo@example.com');
  await expect(page.getByText('“Always be happy in the house of the Lord”')).toBeVisible();
  await expect(page.getByText('Prophet Malumo')).toBeVisible();
  await expect(page.getByText('Give us grace')).toBeVisible();
  await expect(page.getByText('Budget for next year')).toHaveCount(0);
});
