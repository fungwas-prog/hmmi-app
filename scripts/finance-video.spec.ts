/**
 * Records the Finance and Approvals how-to video (public/help/finance.mp4) from the real app,
 * on the emulators, with made-up names. Not part of the test run. To make it again:
 *
 *   1. the voice:  venv/bin/python scripts/narrate.py <model dir> <audio dir> bf_emma 0.95 finance-video-narration.json
 *   2. the screens, each step waiting for its line to be spoken:
 *        npm run build:emulator && npm --prefix functions run build
 *        cp scripts/finance-video.spec.ts tests/e2e/zz-video.spec.ts   (and fix its two ../ imports)
 *        AUDIO_DIR=<audio dir> VIDEO_OUT=<folder> npx firebase emulators:exec \
 *          --only auth,firestore,functions,storage --project demo-hmmi \
 *          "npx playwright test --trace off tests/e2e/zz-video.spec.ts"; rm tests/e2e/zz-video.spec.ts
 *   3. the voice laid over it, encoded small:
 *        python3 scripts/mux-planner-video.py <VIDEO_OUT>/cues.json <audio dir> public/help/finance.mp4
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { grant, makeAdmin, seedPeople } from '../tests/e2e/helpers';

const OUT = process.env.VIDEO_OUT ?? '/tmp/finance-video';

test.beforeAll(async () => {
  await seedPeople({
    'p-admin': 'Mwila Banda',
    'p-mutale': 'Mutale Zulu',
    'p-kondwani': 'Kondwani Phiri',
    'p-bupe': 'Bupe Tembo',
    'p-chanda': 'Chanda Mulenga',
    'p-natasha': 'Natasha Mwale',
  });
  await makeAdmin('mwila@example.com', 'p-admin');
  await grant('mwila@example.com', 'mutale@example.com', 'p-mutale', ['treasurer']);
  await grant('mwila@example.com', 'kondwani@example.com', 'p-kondwani', ['deacon']);
  await grant('mwila@example.com', 'bupe@example.com', 'p-bupe', ['elder']);
});

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
// Each step is spoken as well as captioned: the page waits for the voice to finish, and the
// moment each line starts is kept (cues.json), to lay the voice over the video afterwards.
const NARRATION = JSON.parse(readFileSync('scripts/finance-video-narration.json', 'utf8')) as Record<
  string,
  [string, string]
>;
const SPOKEN = JSON.parse(readFileSync(`${process.env.AUDIO_DIR}/durations.json`, 'utf8')) as Record<string, number>;
const cues: { key: string; at: number }[] = [];
let clock0 = 0;
async function say(page: Page, key: string, extra = 0.7) {
  const [text] = NARRATION[key]!;
  cues.push({ key, at: (Date.now() - clock0) / 1000 });
  await page.evaluate((t) => {
    let c = document.getElementById('vcap');
    if (!c) {
      c = document.createElement('div');
      c.id = 'vcap';
      c.style.cssText =
        'position:fixed;left:10px;right:10px;bottom:84px;z-index:99999;background:#1f2a6b;color:#fff;font:600 19px/1.3 system-ui,sans-serif;padding:12px 14px;border-radius:14px;box-shadow:0 4px 18px rgba(0,0,0,.35);text-align:center;pointer-events:none';
      document.body.append(c);
    }
    c.textContent = t;
  }, text);
  await pause(page, Math.round((SPOKEN[key]! + extra) * 1000));
}
// A ripple where the finger goes, then the tap itself.
async function tap(page: Page, loc: Locator, after = 900) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  await page.evaluate(
    ([x, y]) => {
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;left:${x - 26}px;top:${y - 26}px;width:52px;height:52px;border-radius:50%;background:rgba(255,193,7,.55);border:3px solid #ffc107;z-index:99998;pointer-events:none;transition:transform .5s,opacity .5s`;
      document.body.append(d);
      requestAnimationFrame(() => (d.style.transform = 'scale(1.5)'));
      setTimeout(() => (d.style.opacity = '0'), 450);
      setTimeout(() => d.remove(), 1000);
    },
    [b.x + b.width / 2, b.y + b.height / 2],
  );
  await pause(page, 500);
  await loc.click();
  await pause(page, after);
}

/** The same phone, another person: signs in as them and opens a screen. */
async function become(page: Page, email: string, tab: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto(`/?tab=${tab}`);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await pause(page, 1200);
}
const part = (page: Page, name: string | RegExp) =>
  page.getByRole('navigation', { name: 'Parts of Finance' }).getByRole('button', { name });

test('record the Finance and Approvals video', async ({ browser }, info) => {
  test.setTimeout(400_000);
  const ctx = await browser.newContext({
    ...devices['Pixel 7'],
    baseURL: info.project.use.baseURL,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT, size: { width: 780, height: 1688 } },
  });
  const started = Date.now();
  clock0 = started;
  const page = await ctx.newPage();
  await become(page, 'mutale@example.com', 'finance');
  await expect(page.getByTestId('tile-cash')).toBeVisible();
  const trim = (Date.now() - started) / 1000;

  // The Treasurer: a receipt, then the counted offering.
  await say(page, 'intro');
  await tap(page, part(page, 'Receipts'), 800);
  await say(page, 'receipt');
  await tap(page, page.getByRole('button', { name: '+ Receipt' }), 900);
  const dlg = page.getByRole('dialog', { name: 'New receipt' });
  const giver = dlg.getByLabel("Giver (a member, or type a visitor's name)");
  await giver.pressSequentially('Chanda Mul', { delay: 90 });
  await pause(page, 700);
  await giver.fill('Chanda Mulenga');
  await dlg.getByLabel('Category').selectOption('Tithes');
  await dlg.getByLabel('Amount (K)').pressSequentially('150', { delay: 140 });
  await say(page, 'giver');
  await tap(page, dlg.getByRole('button', { name: 'Save receipt' }), 1300);
  await say(page, 'saved');
  await tap(page, dlg.getByRole('button', { name: 'Done' }), 900);

  await tap(page, page.getByRole('button', { name: '+ Collection' }), 900);
  const col = page.getByRole('dialog', { name: 'New collection (counted offering)' });
  await col.getByLabel('Amount (K)').pressSequentially('1250', { delay: 130 });
  await col.getByLabel('Counted by').pressSequentially('Mutale Zulu', { delay: 60 });
  await col.getByLabel('Verified by').pressSequentially('Natasha Mwale', { delay: 60 });
  await say(page, 'collection');
  await tap(page, col.getByRole('button', { name: 'Save collection' }), 1500);

  // A second person confirms the money.
  await become(page, 'bupe@example.com', 'expenses');
  await expect(page.getByTestId('to-confirm').first()).toBeVisible();
  await say(page, 'second');
  await tap(
    page,
    page
      .getByTestId('to-confirm')
      .first()
      .getByRole('button', { name: /Confirm/ }),
    1600,
  );
  await say(page, 'confirm');
  await tap(
    page,
    page
      .getByTestId('to-confirm')
      .first()
      .getByRole('button', { name: /Confirm/ }),
    1600,
  );

  // Someone asks for money.
  await become(page, 'kondwani@example.com', 'expenses');
  await say(page, 'ask');
  await tap(page, page.getByRole('button', { name: '+ Raise a request' }), 900);
  const ask = page.getByRole('dialog', { name: 'Raise a request' });
  await ask.getByLabel('What the money is for').pressSequentially('Paint for the hall', { delay: 70 });
  await ask.getByLabel('Amount (K)').pressSequentially('650', { delay: 140 });
  await ask.getByLabel('On behalf of (department or person)').fill('Deacons');
  await ask.getByTestId('route-preview').scrollIntoViewIfNeeded();
  await say(page, 'route');
  await tap(page, ask.getByRole('button', { name: 'Raise request' }), 1500);
  await say(page, 'raised');

  // Two Elders approve.
  const request = () => page.getByTestId('request').filter({ hasText: 'Paint for the hall' });
  await become(page, 'bupe@example.com', 'expenses');
  await tap(page, request().getByRole('button', { name: /Paint for the hall/ }), 900);
  await say(page, 'elder');
  await tap(page, request().getByRole('button', { name: 'Approve' }), 1600);
  await become(page, 'mwila@example.com', 'expenses');
  await tap(page, request().getByRole('button', { name: /Paint for the hall/ }), 700);
  await say(page, 'elder2', 0.2);
  await tap(page, request().getByRole('button', { name: 'Approve' }), 2200);

  // The Treasurer pays.
  await become(page, 'mutale@example.com', 'finance');
  await tap(page, part(page, /^Payments/), 900);
  await say(page, 'pay');
  const pay = page.getByTestId('to-pay').filter({ hasText: 'Paint for the hall' });
  await tap(page, pay.getByRole('button', { name: 'Pay K 650.00' }), 900);
  await pay.getByLabel('Reference').pressSequentially('MM-4471', { delay: 90 });
  await say(page, 'paid');
  await tap(page, pay.getByRole('button', { name: 'Paid K 650.00' }), 1600);
  await tap(page, part(page, 'Overview'), 1500);
  await say(page, 'overview');
  await say(page, 'end');
  await pause(page, 600);

  await page.close();
  const file = await page.video()!.path();
  await ctx.close();
  writeFileSync(
    `${OUT}/cues.json`,
    JSON.stringify({ file, trim, cues: cues.map((c) => ({ ...c, at: c.at - trim })) }, null, 1),
  );
  console.log(`VIDEO ${file}\nTRIM ${trim.toFixed(2)}`);
});
