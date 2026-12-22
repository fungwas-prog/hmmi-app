import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from './helpers';

// The site's real Content-Security-Policy (firebase.json), so the voice engine is tested
// under the same rules as on the web: nothing loaded from elsewhere, WebAssembly allowed.
const hosting = JSON.parse(readFileSync('firebase.json', 'utf8')).hosting as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}[];
const LIVE_CSP = hosting[0]!.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')!.value;
// Plus the local emulators the tests talk to.
const CSP = LIVE_CSP.replace('connect-src', 'connect-src http://127.0.0.1:* ws://127.0.0.1:* http://localhost:*');

// Rewriting the page's headers (to add the policy) makes Chrome treat it as a public site,
// which may not reach the emulators on this machine; let it, for this test only.
test.use({
  launchOptions: {
    args: [
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks',
    ],
  },
});

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-mo': 'Mo Member' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
});

async function withPolicy(page: Page) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  await page.route(
    (url) => url.origin === origin,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': CSP } });
    },
  );
  // Notes each sound played (a downloaded voice plays WAV audio) and how long it is.
  await page.addInitScript(() => {
    const w = window as unknown as { __plays: number[] };
    w.__plays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      this.addEventListener('loadedmetadata', () => w.__plays.push(this.duration), { once: true });
      this.muted = true;
      return play.call(this);
    };
  });
}

async function openBible(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('mo@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Bible' }).click();
  await expect(page.locator('#v16')).toBeVisible();
}
const plays = (page: Page) => page.evaluate(() => (window as unknown as { __plays: number[] }).__plays);

test('download a reading voice from our own site; it reads the Bible, also with no signal', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const elsewhere: string[] = [];
  page.on('request', (r) => {
    if (/jsdelivr|cdnjs|huggingface|hf\.co/.test(r.url())) elsewhere.push(r.url());
  });
  await withPolicy(page);
  await openBible(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));

  await page.getByRole('button', { name: 'Voices', exact: true }).click();
  const voices = page.getByTestId('voice-settings');
  const cori = voices.getByRole('listitem').filter({ hasText: 'Cori' });
  // Not on Wi-Fi (as far as the browser knows): the size is confirmed with a second tap.
  await cori.getByRole('button', { name: /^Download \(\d+ MB\)$/ }).click();
  await cori.getByRole('button', { name: /^Tap again: \d+ MB on mobile data$/ }).click();
  await expect(voices.getByText(/^Downloaded\./)).toBeVisible({ timeout: 120_000 });
  await expect(cori.getByText('In use')).toBeVisible();
  await expect(voices.getByRole('combobox', { name: 'Voice' })).toHaveValue('piper:en_GB-cori-medium');

  // It speaks: real audio, about as long as the sentence.
  await voices.getByRole('button', { name: 'Try it' }).click();
  await expect.poll(async () => (await plays(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect((await plays(page))[0]).toBeGreaterThan(1);

  // Reading the chapter aloud uses it, verse by verse.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Read aloud' }).click();
  // (“Getting the voice ready for verse 1…” while the engine starts.)
  await expect(page.getByText(/Reading verse \d+…/)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await plays(page)).length, { timeout: 60_000 }).toBeGreaterThan(2);
  await page.getByRole('button', { name: '❚❚ Pause' }).click();
  await expect(page.getByText(/Paused verse \d+…/)).toBeVisible();
  await page.getByRole('button', { name: '■ Stop' }).click();

  // With no signal, in a fresh page, the voice still reads (from the phone's copy).
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#v16')).toBeVisible({ timeout: 20_000 });
  const before = (await plays(page)).length;
  await page.getByRole('button', { name: 'Voices', exact: true }).click();
  await voices.getByRole('button', { name: 'Try it' }).click();
  await expect.poll(async () => (await plays(page)).length, { timeout: 60_000 }).toBeGreaterThan(before);
  await context.setOffline(false);

  // Removing it frees the space and goes back to the phone's voices.
  await cori.getByRole('button', { name: 'Remove' }).click();
  await expect(cori.getByRole('button', { name: /^Download/ })).toBeVisible();
  await expect(voices.getByRole('combobox', { name: 'Voice' })).toHaveValue('');

  expect(elsewhere, 'no voice file comes from another site').toEqual([]);
});

test('character voices: in the BSB the narrator, the serpent and God each have their own voice', async ({ page }) => {
  test.setTimeout(180_000);
  await withPolicy(page);
  // Notes which speaker each sentence is made with (the character voices have 109).
  await page.addInitScript(() => {
    const w = window as unknown as { __sids: number[] };
    w.__sids = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, msg: unknown, ...rest: unknown[]) {
      const sid = (msg as { sid?: number })?.sid;
      if (typeof sid === 'number') w.__sids.push(sid);
      return (post as (m: unknown, ...r: unknown[]) => void).call(this, msg, ...rest);
    };
  });
  await openBible(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));
  await page.getByRole('button', { name: 'Voices', exact: true }).click();
  const voices = page.getByTestId('voice-settings');
  const cast = voices.getByRole('listitem').filter({ hasText: 'Character voices' });
  await cast.getByRole('button', { name: /^Download/ }).click();
  await cast.getByRole('button', { name: /^Tap again/ }).click();
  await expect(voices.getByText(/each person who speaks now has their own voice/)).toBeVisible({ timeout: 120_000 });
  await expect(voices.getByRole('checkbox', { name: /Character voices — the narrator/ })).toBeChecked();
  await expect(cast.getByText('Ready')).toBeVisible();

  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('combobox', { name: 'Translation' }).selectOption('BSB');
  await page.getByRole('button', { name: /▾$/ }).click();
  await page.getByPlaceholder('Type e.g. John 3:16, Ps 23, 1 Cor 13').fill('Gen 3');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.locator('#v1')).toContainText('serpent');
  await page.getByRole('button', { name: 'Read aloud' }).click();
  // Verse 1: the narrator (95), the serpent (a man, 60), and God quoted in his words (God's voice, 76).
  await expect
    .poll(
      async () => [...new Set(await page.evaluate(() => (window as unknown as { __sids: number[] }).__sids))].sort(),
      {
        timeout: 90_000,
      },
    )
    .toEqual(expect.arrayContaining([60, 76, 95]));
  await expect.poll(async () => (await plays(page)).length, { timeout: 60_000 }).toBeGreaterThan(2);
  await page.getByRole('button', { name: '■ Stop' }).click();

  // The KJV too, from the speakers stored with our text: John 4, Jesus (10) and the woman (90).
  await page.evaluate(() => ((window as unknown as { __sids: number[] }).__sids = []));
  await page.getByRole('combobox', { name: 'Translation' }).selectOption('KJV');
  await page.getByRole('button', { name: /▾$/ }).click();
  await page.getByPlaceholder('Type e.g. John 3:16, Ps 23, 1 Cor 13').fill('John 4:7');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.locator('#v7')).toContainText('Give me to drink');
  await page.getByRole('button', { name: 'Read aloud' }).click();
  await expect
    .poll(async () => [...new Set(await page.evaluate(() => (window as unknown as { __sids: number[] }).__sids))], {
      timeout: 90_000,
    })
    .toEqual(expect.arrayContaining([10, 90, 95]));
  await page.getByRole('button', { name: '■ Stop' }).click();
});

test('two voices take turns without a long silence between them', async ({ page }) => {
  test.setTimeout(120_000);
  // When each piece of speech starts and ends.
  await page.addInitScript(() => {
    const w = window as unknown as { __ev: { t: number; end: boolean }[] };
    w.__ev = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      this.muted = true;
      this.addEventListener('playing', () => w.__ev.push({ t: performance.now(), end: false }), { once: true });
      this.addEventListener('ended', () => w.__ev.push({ t: performance.now(), end: true }), { once: true });
      return play.call(this);
    };
  });
  await openBible(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));
  // Both voices straight into the phone's copy.
  await page.evaluate(async () => {
    const c = await caches.open('hmmi-voice-v1');
    const m = (await (await fetch('/voice/manifest.json')).json()) as {
      engine: { files: string[] };
      voices: { files: string[]; cast?: boolean }[];
    };
    const files = [...m.engine.files, ...m.voices.filter((v) => !v.cast).flatMap((v) => v.files), 'manifest.json'];
    for (const f of files) await c.add('/voice/' + f);
    localStorage.setItem('hmmi:voice', 'piper:en_GB-cori-medium');
    localStorage.setItem('hmmi:voice-christ', 'piper:en_GB-northern_english_male-medium');
  });
  await page.reload();
  // John 3: the narrator, and the words of Christ in the second voice.
  await expect(page.locator('#v16')).toBeVisible();
  await page.waitForFunction(async () => (await caches.open('hmmi-voice-v1')).match('/voice/manifest.json'));
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Read aloud' }).click();
  const events = () => page.evaluate(() => (window as unknown as { __ev: { t: number; end: boolean }[] }).__ev);
  await expect.poll(async () => (await events()).length, { timeout: 80_000 }).toBeGreaterThan(12);
  const ev = await events();
  const gaps = ev.flatMap((e, i) => (!e.end && ev[i - 1]?.end ? [Math.round(e.t - ev[i - 1]!.t)] : []));
  // Seconds, when each change of voice loaded the voice again; a slow test machine is allowed for.
  expect(Math.max(...gaps), `gaps: ${gaps.join(', ')} ms`).toBeLessThan(1500);
  await page.getByRole('button', { name: '■ Stop' }).click();
});

test('the player stays in reach down a long chapter, and reads from the verse in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    // A voice that never finishes, so the verse stays put.
    SpeechSynthesis.prototype.speak = () => {};
    Object.defineProperty(SpeechSynthesis.prototype, 'speaking', { get: () => true });
  });
  await openBible(page);
  const player = page.getByTestId('bible-player');
  const shots = process.env.SHOTS;
  for (const v of ['#v1', '#v20', '#v36']) {
    await page.locator(v).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await expect(player.getByRole('button', { name: 'Read aloud' })).toBeInViewport({ ratio: 1 });
    await expect(player.getByRole('button', { name: 'Voices' })).toBeInViewport({ ratio: 1 });
    if (shots) await page.screenshot({ path: `${shots}/b-${v.slice(1)}.png` });
  }
  await page.locator('#v20').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await player.getByRole('button', { name: 'Read aloud' }).click();
  await expect(player).toContainText(/Reading verse 1[5-9]…/);
  // Nothing runs off the side, down to the narrowest phones.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const over = () => player.evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(await over()).toBeLessThanOrEqual(0);
  }
  if (shots) await page.screenshot({ path: `${shots}/b-reading.png` });
  // Voices open over the page; the reading waits, and goes on when they are closed.
  await player.getByRole('button', { name: 'Voices' }).click();
  await expect(page.getByTestId('voice-settings')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/b-voices.png` });
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(player).toContainText(/Reading verse 1[5-9]…/);
  await page.locator('#v18').click();
  if (shots) {
    await page.screenshot({ path: `${shots}/b-chosen.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${shots}/b-desk.png` });
  }
  await player.getByRole('button', { name: '■ Stop' }).click();
  await expect(player.getByRole('button', { name: 'Read aloud' })).toBeVisible();
});

test('a phone that lists the same voice twice still opens the Bible, with each voice once', async ({ page }) => {
  await page.addInitScript(() => {
    const twin = { voiceURI: 'same', name: 'British voice', lang: 'en-GB', default: false, localService: true };
    speechSynthesis.getVoices = () => [twin, { ...twin }] as SpeechSynthesisVoice[];
  });
  await openBible(page);
  await page.getByRole('button', { name: 'Voices', exact: true }).first().click();
  const voices = page.getByRole('dialog').getByRole('combobox', { name: 'Voice', exact: true });
  await expect(voices.locator('option')).toHaveText(['The best voice here', 'British voice (en-GB)']);
});
