import { expect, test } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-mo': 'Mo Member' },
    {
      'serviceNotes/2026-02-14~sabbath-service': {
        date: '2026-02-14',
        service: 'Sabbath Service',
        sermonTitle: "Key aspects of hearing God's voice",
        preacher: 'Apostle Phiri',
        readings: 'Colossians 3:1; John 10:27',
        prayerPoints: '• For wisdom • For the youth',
        leadersOnly: false,
      },
      'serviceNotes/2026-03-28~sabbath-service': {
        date: '2026-03-28',
        service: 'Sabbath Service',
        sermonTitle: 'Always be happy in the house of the Lord',
        preacher: 'Prophet Malumo',
        readings: 'Psalms 23:6',
        leadersOnly: false,
      },
      'serviceNotes/2026-04-01~church-board': {
        date: '2026-04-01',
        service: 'Church Board',
        sermonTitle: 'Budget',
        leadersOnly: true,
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
});

test('members read past sermon notes, search them, and open the readings in the Bible', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('mo@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' }).click();
  await expect(page.getByTestId('sermon-note')).toHaveCount(2);
  await expect(page.getByTestId('sermon-note').first()).toContainText('Always be happy');
  await expect(page.getByText('Budget')).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Search sermon notes' }).fill('phiri');
  await expect(page.getByTestId('sermon-note')).toHaveCount(1);
  await page.getByRole('button', { name: /hearing God's voice/ }).click();
  await expect(page.getByText('For the youth')).toBeVisible();
  // The reading opens over the notes; Close returns to them as they were.
  await page.getByRole('button', { name: 'Read John 10:27' }).click();
  const peek = page.getByTestId('bible-peek');
  await expect(peek).toContainText('My sheep hear my voice');
  await page
    .getByRole('dialog', { name: /John 10:27/ })
    .getByRole('button', { name: 'Close' })
    .click();
  await expect(page.getByText('For the youth')).toBeVisible();
  // Or the whole Bible, over the page, with Back to it.
  await page.getByRole('button', { name: 'Read John 10:27' }).click();
  await page.getByRole('button', { name: 'Open in the Bible' }).click();
  await expect(page.locator('#bb-title')).toHaveText('John 10');
  await page.getByRole('button', { name: '‹ Back to Library' }).click();
  await expect(page.getByText('For the youth')).toBeVisible();
  // The phone's Back closes the passage too.
  await page.getByRole('button', { name: 'Read John 10:27' }).click();
  await expect(peek).toBeVisible();
  await page.goBack();
  await expect(peek).toHaveCount(0);
  await expect(page.getByText('For the youth')).toBeVisible();
});

test('Elders upload recordings and documents; members play and open them', async ({ page, browser }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('tab', { name: /Recordings/ }).click();
  await expect(page.getByText('No recordings yet.')).toBeVisible();

  await page.getByRole('button', { name: '+ Upload recording' }).click();
  // A tiny MP3-typed file stands in for a sermon recording.
  await page.getByLabel(/File \(up to 300 MB\)/).setInputFiles({
    name: 'sabbath_sermon.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.alloc(2048, 1),
  });
  await expect(page.getByLabel('Title')).toHaveValue('sabbath sermon');
  await page.getByLabel('Title').fill('Walking in the Spirit');
  await page.getByLabel('Preacher / speaker').fill('Apostle Phiri');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Uploaded');
  await expect(page.getByTestId('library-item')).toContainText('Walking in the Spirit');

  await page.getByRole('tab', { name: /Documents/ }).click();
  await page.getByRole('button', { name: '+ Upload document' }).click();
  await page.getByLabel(/File \(up to 30 MB\)/).setInputFiles({
    name: 'board-minutes.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await page.getByLabel('For leaders only').check();
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByTestId('library-item')).toContainText('board minutes');
  await expect(page.getByTestId('library-item')).toContainText('Leaders only');

  // A member sees the recording (not the leaders-only document) and plays it.
  const ctx = await browser.newContext();
  const mo = await ctx.newPage();
  await mo.goto('/');
  await mo.waitForFunction(() => '__hmmiTestSignIn' in window);
  await mo.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('mo@example.com'),
  );
  await mo.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' }).click();
  await mo.getByRole('tab', { name: /Recordings/ }).click();
  await expect(mo.getByTestId('library-item')).toContainText('Apostle Phiri');
  await expect(mo.getByRole('button', { name: 'Upload recording' })).toHaveCount(0);
  await mo.getByRole('button', { name: '▶ Listen' }).click();
  await expect(mo.locator('audio')).toHaveAttribute('src', /library%2F.+sabbath_sermon\.mp3/);
  await mo.getByRole('tab', { name: /Documents/ }).click();
  await expect(mo.getByText('No documents yet.')).toBeVisible();
  await ctx.close();
});

test('Elders plan devotions and add video links; members read today’s word on Home', async ({ page, browser }) => {
  const { churchDate } = await import('../../shared/attendance');
  const today = churchDate(Date.now());
  const day = Number(today.slice(8));
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('tab', { name: /Devotions/ }).click();

  await page.getByRole('button', { name: /Set the theme/ }).click();
  const th = page.getByRole('dialog');
  await th.getByLabel('Theme').fill('Walking in the Spirit');
  await th.getByLabel('Scripture').fill('Galatians 5:16');
  await th.getByRole('button', { name: 'Save theme' }).click();
  await expect(page.getByRole('region', { name: 'Theme for the month' })).toContainText('Walking in the Spirit');

  // A reading for every day up to today, typed one line per day.
  await page.getByRole('button', { name: '📅 Plan the readings' }).click();
  const plan = page.getByRole('dialog');
  await plan.getByLabel('Readings').fill(Array.from({ length: day }, (_, i) => `Psalm ${i + 1}`).join('\n'));
  await plan.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByTestId('devotion')).toHaveCount(day);
  await expect(page.getByTestId('devotion').first()).toContainText(`Psalm ${day}`);

  await page.getByTestId('devotion').first().getByRole('button', { name: '✏️ Edit' }).click();
  const ed = page.getByRole('dialog', { name: 'Reading and devotion' });
  await ed.getByLabel('Title').fill('Rest in Him');
  await ed.getByLabel('Devotion').fill('Come to me, all who are weary.');
  await ed.getByLabel('Prayer points').fill('For the sick');
  await ed.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('devotion').first()).toContainText('Rest in Him');

  await page.getByRole('tab', { name: /Videos/ }).click();
  await page.getByRole('button', { name: '+ Add video link' }).click();
  const v = page.getByRole('dialog', { name: 'Add a video link' });
  await v.getByLabel(/Link/).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await v.getByLabel('Title').fill('Christmas programme');
  await v.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('library-item')).toContainText('Christmas programme');

  // A member: today's word on Home, the reading opens the Bible, and the video is there.
  const ctx = await browser.newContext();
  const mo = await ctx.newPage();
  await mo.goto('/');
  await mo.waitForFunction(() => '__hmmiTestSignIn' in window);
  await mo.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('mo@example.com'),
  );
  const word = mo.getByTestId('today-word');
  await expect(word).toContainText('Walking in the Spirit');
  await expect(word).toContainText('Rest in Him');
  await expect(word).toContainText('For the sick');
  await word.getByRole('button', { name: '🙏 Devotions this month' }).click();
  await expect(mo.getByRole('tab', { name: /Devotions/ })).toHaveAttribute('aria-selected', 'true');
  await expect(mo.getByRole('button', { name: '+ Day' })).toHaveCount(0);
  await mo.getByRole('tab', { name: /Videos/ }).click();
  await expect(mo.getByRole('button', { name: '▶ Watch' })).toBeVisible();
  await expect(mo.getByRole('link', { name: 'Open link ↗' })).toHaveAttribute('href', /youtube\.com/);
  await mo.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await mo
    .getByTestId('today-word')
    .getByRole('button', { name: `Read Psalm ${day}` })
    .click();
  await expect(mo.getByTestId('bible-peek')).toBeVisible();
  await mo.getByRole('button', { name: 'Open in the Bible' }).click();
  await expect(mo.locator('#bb-title')).toHaveText(`Psalms ${day}`);
  await ctx.close();
});
