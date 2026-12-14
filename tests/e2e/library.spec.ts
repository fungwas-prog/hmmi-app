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
  await page.getByRole('button', { name: 'Open John 10:27 in the Bible' }).click();
  await expect(page.locator('#bb-title')).toHaveText('John 10');
});

test('Elders upload recordings and documents; members play and open them', async ({ page, browser }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Shortcuts' }).getByRole('button', { name: 'Library' }).click();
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
