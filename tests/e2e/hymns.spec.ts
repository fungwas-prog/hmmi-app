import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';
import { bookEntries, type Hymnal } from '../../shared/hymns';

const hymnal: Hymnal = {
  cis: JSON.parse(readFileSync('content/hymns/cis.json', 'utf8')),
  sdah: JSON.parse(readFileSync('content/hymns/sdah.json', 'utf8')),
};
const pew12 = bookEntries(hymnal, 'z').find((e) => e.num === 12)!;
const limited = bookEntries(hymnal, 'sdah').find((e) => e.hymn.cr)!;
const sdahWithTune = bookEntries(hymnal, 'sdah').find((e) => !e.hymn.cr && e.verses.length > 1)!;

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

async function openHymns(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Hymns' }).click();
  await expect(page.getByRole('combobox', { name: 'Hymn book' })).toBeVisible();
}

async function openNumber(page: Page, n: number) {
  for (const d of String(n)) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
}

test('find a hymn by number, keep it as a favourite, search, present', async ({ page }) => {
  await openHymns(page);
  await openNumber(page, 12);
  await expect(page.getByRole('heading', { name: pew12.title })).toBeVisible();
  await expect(page.getByText('CIS · No. 12')).toBeVisible();

  await page.getByRole('button', { name: '☆ Add to favourites' }).click();
  await expect(page.getByRole('status')).toHaveText('Added to favourites');

  await page.getByRole('button', { name: '📺 Present' }).click();
  const slides = page.getByRole('dialog', { name: /Presenting/ });
  await expect(slides.getByText(/^1 \/ \d+$/)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(slides.getByText(/^2 \/ \d+$/)).toBeVisible();
  await slides.getByRole('button', { name: '✕ Close' }).click();

  await page.getByRole('button', { name: '‹ Hymns' }).click();
  await page.getByRole('tab', { name: '★ Favourites' }).click();
  await expect(page.getByRole('button', { name: `12 ${pew12.title}` })).toBeVisible();

  await page.getByRole('tab', { name: 'Titles' }).click();
  await page.getByPlaceholder('Search title, first line or words…').fill(pew12.title.slice(0, 12));
  await expect(page.getByRole('button', { name: new RegExp(`^12 `) })).toBeVisible();

  await page.getByRole('combobox', { name: 'Hymn book' }).selectOption('sdah');
  // SDA hymns take the topics of their Christ in Song twins.
  await page.getByRole('tab', { name: 'Topics' }).click();
  await expect(page.getByRole('button', { name: /Invitation and Repentance/ }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Number' }).click();
  await openNumber(page, limited.num);
  await expect(page.getByText(/still under copyright/)).toContainText(limited.hymn.f!);
});

test('after saving the tunes once, hymns and music work with no network (Phase 2 gate)', async ({ page, context }) => {
  await openHymns(page);
  await page.getByText(/Music on this phone/).click();
  await page.getByRole('button', { name: 'Save all tunes' }).click();
  await expect(page.getByText('Saved on this phone for offline use.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Music on this phone: 953 of 953 tunes/)).toBeVisible();
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));

  await context.setOffline(true);
  await page.reload();
  // The app reopens on Hymns, from the phone's copy.
  await page.getByRole('combobox', { name: 'Hymn book' }).selectOption('sdah');
  await openNumber(page, sdahWithTune.num);
  await expect(page.getByRole('heading', { name: sdahWithTune.title })).toBeVisible();
  await page.getByRole('button', { name: '▶ Play' }).click();
  await expect(page.getByText(/♪ (Intro|Verse 1 of)/)).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: '■ Stop' }).click();
  await context.setOffline(false);
});

test('the line being sung lights up while the music plays, and Present follows it', async ({ page }) => {
  await openHymns(page);
  await openNumber(page, pew12.num);
  await expect(page.getByRole('heading', { name: pew12.title })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: 'Intro' }).uncheck();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '▶ Play' }).click();

  const lit = page.locator('.text .ln.on');
  await expect(lit).toHaveCount(1, { timeout: 10_000 });
  await expect(lit).toHaveText(pew12.verses[0]!.l[0]!);
  // A few seconds on, a later line of verse 1 is lit.
  await expect(lit).toHaveText(pew12.verses[0]!.l[1]!, { timeout: 20_000 });

  await page.getByRole('button', { name: '📺 Present' }).click();
  const slide = page.getByRole('dialog', { name: `Presenting ${pew12.title}` });
  await expect(slide.locator('.ln.on')).toHaveCount(1);
  await slide.getByRole('button', { name: '■ Stop' }).click();
  await expect(slide.locator('.ln.on')).toHaveCount(0);
  await expect(slide.getByRole('button', { name: '▶ Play' })).toBeVisible();
});

test('an Elder taps along to set where each line starts, for everyone', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  // Hymns is under More for an Admin.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: /Hymns/ }).first().click();
  await expect(page.getByRole('combobox', { name: 'Hymn book' })).toBeVisible();
  await openNumber(page, pew12.num);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: 'Intro' }).uncheck();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '▶ Play' }).click();
  await page.getByRole('button', { name: '✋ Set timing' }).click();

  const v1 = pew12.verses[0]!;
  const lines = [...v1.l, ...(v1.r ?? pew12.hymn.r ?? [])];
  await expect(page.locator('.text .ln.on')).toHaveCount(1, { timeout: 10_000 });
  for (const line of lines.slice(1)) {
    await page.getByRole('button', { name: `✋ Tap: “${line}”` }).click();
    await page.waitForTimeout(400);
  }
  await expect(page.getByText('Timing saved for everyone.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Auto timing' })).toBeVisible();
  // Saved for everyone: one starting note per line, in order.
  await expect
    .poll(async () => {
      const t = (await readAll('hymnTiming')).find((d) => d.id === String(pew12.hymn.n))?.data as
        { idx?: number[] } | undefined;
      return t?.idx?.length === lines.length && t.idx.every((x, k) => !k || x > t.idx![k - 1]!);
    })
    .toBe(true);
  await page.getByRole('button', { name: 'Auto timing' }).click();
  await expect(page.getByText('Back to automatic timing.')).toBeVisible();
  await page.getByRole('button', { name: '■ Stop' }).click();
});

test('on a slow phone the music starts with the first notes, none silent or late', async ({ page }) => {
  // Record when each note is handed to the audio engine, against the engine's clock.
  await page.addInitScript(() => {
    const w = window as unknown as { __notes: { lead: number; at: number }[] };
    w.__notes = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when?: number) {
      w.__notes.push({ lead: (when ?? 0) - this.context.currentTime, at: this.context.currentTime });
      return start.call(this, when);
    };
  });
  await openHymns(page);
  await openNumber(page, pew12.num);
  // A phone about six times slower than this computer.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: 'Intro' }).uncheck();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: '▶ Play' }).click();
  await expect(page.locator('.text .ln.on')).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(3000);
  const notes = await page.evaluate(() => (window as unknown as { __notes: { lead: number }[] }).__notes);
  await page.getByRole('button', { name: '■ Stop' }).click();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(notes.length).toBeGreaterThan(10);
  // Nothing scheduled after its moment (those notes are silent) ...
  expect(notes.filter((n) => n.lead < -0.01)).toHaveLength(0);
  // ... and nothing far ahead: notes go to the engine shortly before they sound.
  expect(Math.max(...notes.map((n) => n.lead))).toBeLessThan(0.8);
});

test('Auto DJ shows what is next, moves on to it and plays it; 👍 is kept with the account', async ({ page }) => {
  await openHymns(page);
  await openNumber(page, pew12.num);
  await page.getByRole('button', { name: 'I like this hymn' }).click();
  await expect(page.getByRole('button', { name: 'I like this hymn' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '🔀 Auto DJ' }).click();
  await page.getByRole('combobox', { name: 'Which hymns' }).selectOption('cis');
  await page.getByRole('button', { name: '▶ Play' }).click();
  const next = page.getByTestId('up-next');
  await expect(next).toContainText(/Up next: CIS \d+ · /);
  const title = (await next.textContent())!.replace(/^Up next: CIS \d+ · /, '').trim();
  await page.getByRole('button', { name: 'Skip to the next hymn' }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  // It starts by itself.
  await expect(page.getByRole('button', { name: '■ Stop' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: '■ Stop' }).click();
  await page.getByRole('button', { name: '🔀 Auto DJ' }).click();
  await expect
    .poll(
      async () => {
        const p = (await readAll('userPrefs'))[0]?.data as
          { like?: Record<string, number>; heard?: object } | undefined;
        return p?.like?.[String(pew12.hymn.n)];
      },
      { timeout: 15_000 },
    )
    .toBe(1);
});

test('on Wi-Fi the music saves itself in the background', async ({ page }) => {
  test.setTimeout(120_000);
  // Pretend the phone is on Wi-Fi with Data Saver off.
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'connection', {
      get: () => ({ type: 'wifi', saveData: false, addEventListener() {} }),
    }),
  );
  await openHymns(page);
  await expect(page.getByText(/Music on this phone: 953 of 953 tunes/)).toBeVisible({ timeout: 100_000 });
});
