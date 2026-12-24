import { expect, test, type Page } from '@playwright/test';
import { addDays, churchDate } from '../../shared/attendance';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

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
      // (A service of its own name: notes written "today" in a later test take the day's usual
      // service, which from Wednesday to Friday is the midweek one, and would stand in for these.)
      [`serviceNotes/${addDays(today, -2)}~bible-study`]: {
        date: addDays(today, -2),
        service: 'Bible Study',
        sermonTitle: 'Faith that waits',
        preacher: 'Elder Banda',
        readings: 'Matthew 25:1-13',
        notes: [
          'Theme: Private devotion sustains public witness.',
          '18:00 - Opening prayer',
          '18:05 - Song 214',
          '1. The lamp and the oil',
          'Everyone carried a lamp, as in Matthew 25:1-4.',
          'Pray: Lord, fill our lamps with your Spirit.',
          '- The lamp is what others see',
          '- The oil is daily time with God',
          'TAKEAWAYS',
          '- Guard your quiet time',
        ].join('\n'),
        prayerPoints: 'Keep our lamps burning\nGive us oil for the delay',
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
      'people/p-ann': { name: 'Ann Banda', kind: 'member', phone: '0977 123456' },
      'birthdays/p-ann': { name: 'Ann Banda', md: today.slice(5) },
      'birthdays/p-uma': { name: 'Uma Usher', md: addDays(today, 3).slice(5) },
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
  // Up to four of the screens under More are one tap away on Home.
  await expect(
    page.getByRole('navigation', { name: 'Shortcuts' }).getByRole('button', { name: 'Hymns' }),
  ).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('tab', { name: /Notes/ })).toBeVisible();
});

test('members do not see leaders-only notes', async ({ page }) => {
  await signIn(page, 'mo@example.com');
  await expect(page.getByText('“Always be happy in the house of the Lord”')).toBeVisible();
  await expect(page.getByText('Prophet Malumo')).toBeVisible();
  await expect(page.getByText('Give us grace')).toBeVisible();
  await expect(page.getByText('Budget for next year')).toHaveCount(0);
  // A reading opens over Home; then, if wanted, the Bible at that verse.
  await page.getByRole('button', { name: 'Read Psalms 23:6' }).click();
  await expect(page.getByTestId('bible-peek')).toContainText('Surely goodness and mercy');
  await page.getByRole('button', { name: 'Open in the Bible' }).click();
  await expect(page.locator('#bb-title')).toHaveText('Psalms 23');
  await expect(page.locator('#v6')).toBeInViewport();
  await page.getByRole('button', { name: '‹ Back to Home' }).click();
  await expect(page.getByText('Prophet Malumo')).toBeVisible();
});

test('an Elder writes service notes, an announcement and a programme; members see them', async ({
  page,
  browser,
}, info) => {
  await signIn(page, 'pat@example.com');
  await page.getByRole('button', { name: '+ Service notes' }).click();
  let dlg = page.getByRole('dialog', { name: 'New service notes' });
  await dlg.getByLabel('Sermon title').fill('Walking in the light');
  await dlg.getByLabel('Preacher(s)').fill('Elder Banda');
  await dlg.getByLabel('Readings').fill('1 John 1:7');
  await dlg.getByLabel('Prayer points (one per line)').fill('For the sick\nFor the youth');
  await dlg.getByLabel('Readings').press('Enter');
  await expect(page.getByText('“Walking in the light”')).toBeVisible();
  await expect(page.getByText('For the youth')).toBeVisible();

  // Editing keeps the same service and day.
  await page
    .getByRole('region', { name: 'Service notes' })
    .filter({ hasText: 'Walking in the light' })
    .getByRole('button', { name: 'Edit' })
    .click();
  dlg = page.getByRole('dialog', { name: 'Edit service notes' });
  await expect(dlg.getByLabel('Date')).toBeDisabled();
  await dlg.getByLabel('Preacher(s)').fill('Elder Banda; Sis Phiri');
  await dlg.getByLabel('Preacher(s)').press('Enter');
  await expect(page.getByText('Elder Banda; Sis Phiri')).toBeVisible();

  await page
    .getByRole('heading', { name: /Upcoming programmes/ })
    .getByRole('button', { name: '+ Add' })
    .click();
  dlg = page.getByRole('dialog', { name: 'New upcoming programme' });
  await dlg.getByLabel('Title').fill('Youth Camp');
  await dlg.getByLabel('Starts').fill(addDays(today, 10));
  await dlg.getByLabel('Place').fill('Mukuba');
  await dlg.getByLabel('Place').press('Enter');
  await expect(page.getByText('Youth Camp')).toBeVisible();

  // A member sees what the Elder wrote, without the Elder's buttons.
  const mo = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(mo, 'mo@example.com');
  await expect(mo.getByText('“Walking in the light”')).toBeVisible();
  await expect(mo.getByText('Youth Camp')).toBeVisible();
  await expect(mo.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(mo.getByRole('button', { name: '+ Service notes' })).toHaveCount(0);

  // The Elder removes the programme.
  await page.getByText('Youth Camp').locator('..').getByRole('button', { name: 'Edit' }).click();
  dlg = page.getByRole('dialog', { name: 'Edit upcoming programme' });
  await dlg.getByRole('button', { name: 'Remove' }).click();
  await dlg.getByRole('button', { name: 'Sure? Remove' }).click();
  await expect(page.getByText('Youth Camp')).toHaveCount(0);
  await expect(mo.getByText('Youth Camp')).toHaveCount(0);
});

test('birthdays: day and month for everyone, a greeting for ushers, and members add their own', async ({
  page,
  browser,
}, info) => {
  await signIn(page, 'uma@example.com');
  const ann = page.getByTestId('birthday').filter({ hasText: 'Ann Banda' });
  await expect(ann).toContainText('Today');
  await expect(ann.getByRole('link', { name: 'Greet' })).toHaveAttribute(
    'href',
    /wa\.me\/260977123456\?text=Happy%20birthday%20Ann/,
  );
  await expect(page.getByTestId('birthday').filter({ hasText: 'Uma Usher' })).toBeVisible();
  // Uma's own birthday is known, so she is not asked.
  await expect(page.getByText('When is your birthday?')).toHaveCount(0);

  const mo = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(mo, 'mo@example.com');
  await expect(mo.getByTestId('birthday').filter({ hasText: 'Ann Banda' })).toContainText('Today');
  await expect(mo.getByRole('link', { name: 'Greet' })).toHaveCount(0);
  await mo.getByRole('combobox', { name: 'Day' }).selectOption('14');
  await mo.getByRole('combobox', { name: 'Month' }).selectOption({ label: 'March' });
  await mo.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(mo.getByText('When is your birthday?')).toHaveCount(0);
  await expect
    .poll(async () => (await readAll('birthdays')).find((d) => d.id === 'p-mo')?.data)
    .toMatchObject({ name: 'Mo Member', md: '03-14' });
  expect(Object.keys((await readAll('birthdays')).find((d) => d.id === 'p-mo')!.data)).not.toContain('year');
});

test('the user guide shows each person their topics first, and searches', async ({ page }) => {
  await signIn(page, 'mo@example.com');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Guide' }).click();
  await expect(page.getByRole('heading', { name: 'How to use the app' })).toBeVisible();
  await page.getByRole('button', { name: /Bible/ }).first().click();
  await expect(page.getByText(/Tap or click verses to select them/)).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search the guide' }).fill('receipt');
  await expect(page.getByRole('heading', { name: 'For other roles' })).toBeVisible();
  await expect(page.getByTestId('guide-topic').filter({ hasText: 'Approvals: asking for money' })).toBeVisible();
});

test('service notes open as a study: sections, a verse to read, and Back returns to Home', async ({ page }) => {
  await signIn(page, 'mo@example.com');
  const card = page.getByRole('region', { name: 'Service notes' }).filter({ hasText: 'Faith that waits' });
  await expect(card.getByText('Private devotion sustains public witness.')).toHaveCount(0);
  await card.getByRole('button', { name: 'Read the study' }).click();

  const study = page.getByTestId('study-reader');
  await expect(study.getByRole('heading', { name: 'Faith that waits' })).toBeVisible();
  await expect(study.getByText('Private devotion sustains public witness.')).toBeVisible();
  await expect(study.getByRole('heading', { name: '1. The lamp and the oil' })).toBeVisible();
  await expect(study.getByRole('heading', { name: 'Order of service' })).toBeVisible();
  await expect(study.getByText('18:05 - Song 214')).toBeVisible();
  // A hymn number is not a Bible reading: it opens the hymn.
  await expect(study.getByRole('link', { name: 'Read Song 214' })).toHaveCount(0);
  await expect(study.getByRole('link', { name: 'Open Song 214' })).toBeVisible();
  await expect(study.getByRole('heading', { name: 'Key takeaways' })).toBeVisible();

  // A verse in the text opens the passage over the study; closing it comes back to the study.
  await study.getByRole('link', { name: 'Read Matthew 25:1-4' }).click();
  const peek = page.getByTestId('bible-peek');
  await expect(peek).toContainText('kingdom of heaven');
  await page
    .getByRole('dialog', { name: /Matthew 25/ })
    .getByLabel('Close')
    .click();
  await expect(peek).toHaveCount(0);
  await expect(study).toBeVisible();

  // The phone's Back closes the study and stays on Home.
  await page.goBack();
  await expect(study).toHaveCount(0);
  await expect(card).toBeVisible();

  // So does Escape.
  await card.getByRole('button', { name: 'Read the study' }).click();
  await expect(study).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(study).toHaveCount(0);
  await expect(card).toBeVisible();

  // A hymn number in the order of service opens that hymn.
  await card.getByRole('button', { name: 'Read the study' }).click();
  await study.getByRole('link', { name: 'Open Song 214' }).click();
  await expect(page.getByText(/· No\. 214/)).toBeVisible({ timeout: 20_000 });
});

test('a study to pray through, lead in 30 minutes, and reflect on privately', async ({ page }) => {
  await signIn(page, 'mo@example.com');
  const card = page.getByRole('region', { name: 'Service notes' }).filter({ hasText: 'Faith that waits' });
  await card.getByRole('button', { name: 'Read the study' }).click();
  const study = page.getByTestId('study-reader');

  // Pause and pray: after the part with a "Pray:" line, and at the end (short or full).
  const prayers = study.getByTestId('pray-card');
  await expect(prayers.first()).toContainText('Lord, fill our lamps with your Spirit.');
  const end = prayers.last();
  await expect(end).toContainText('Keep our lamps burning');
  await expect(end).not.toContainText('Give us oil for the delay');
  await expect(end).toContainText('1 more in Full.');
  await study.getByRole('button', { name: 'Full' }).click();
  await expect(end).toContainText('Give us oil for the delay');

  // Lead it in 30 minutes: a plan, then a timer for each step.
  await study.getByRole('button', { name: 'Lead this study' }).click();
  const plan = page.getByRole('dialog', { name: 'Lead this study' });
  await plan.getByLabel('Time for the study').selectOption('30');
  await expect(plan).toContainText('30 minutes in all.');
  await expect(plan.getByRole('listitem').first()).toContainText('Welcome and opening prayer');
  await plan.getByRole('button', { name: 'Start' }).click();
  const bar = study.getByRole('group', { name: 'Leading the study' });
  await expect(bar).toContainText('1. Welcome and opening prayer');
  await expect(bar.getByTestId('lead-clock')).toHaveText(/^4:5\d|5:00$/);
  await bar.getByRole('button', { name: 'Next' }).click();
  await expect(bar).toContainText('2. 1. The lamp and the oil');

  // My reflections: kept on this phone, there again when the study is reopened.
  await study.getByLabel('What is God saying to me through this?').fill('To keep my oil topped up daily.');
  await study.getByRole('button', { name: 'Close the study' }).click();
  await card.getByRole('button', { name: 'Read the study' }).click();
  await expect(study.getByLabel('What is God saying to me through this?')).toHaveValue(
    'To keep my oil topped up daily.',
  );
});
