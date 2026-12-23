/**
 * Records the Planner how-to video (public/help/planner.mp4) from the real app, on the
 * emulators, with made-up names. Not part of the test run. To make it again:
 *
 *   1. the voice:  venv/bin/python scripts/narrate.py <model dir> <audio dir>      (see narrate.py)
 *   2. the screens, each step waiting for its line to be spoken:
 *        npm run build:emulator && npm --prefix functions run build
 *        cp scripts/planner-video.spec.ts tests/e2e/zz-video.spec.ts   (and fix its two ../ imports)
 *        AUDIO_DIR=<audio dir> VIDEO_OUT=<folder> npx firebase emulators:exec \
 *          --only auth,firestore,functions,storage --project demo-hmmi \
 *          "npx playwright test --trace off tests/e2e/zz-video.spec.ts"; rm tests/e2e/zz-video.spec.ts
 *   3. the voice laid over it, encoded small (a computer voice, Kokoro; see narrate.py):
 *        python3 scripts/mux-planner-video.py <VIDEO_OUT>/cues.json <audio dir> public/help/planner.mp4
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { makeAdmin, seedPeople } from '../tests/e2e/helpers';
import { addDays, churchDate } from '../shared/attendance';

const OUT = process.env.VIDEO_OUT ?? '/tmp/planner-video';
const today = churchDate(Date.now());

test.beforeAll(async () => {
  const people: Record<string, string> = {
    'p-admin': 'Pat Admin',
    'p-chanda': 'Chanda Mulenga',
    'p-bupe': 'Bupe Tembo',
    'p-mwila': 'Mwila Banda',
    'p-kondwani': 'Kondwani Phiri',
  };
  const who = (id: string, name: string) => ({ id, personId: id, name, confirmed: 'Yes', needsT: false, tAmt: null });
  const t = (title: string, extra: Record<string, unknown> = {}) => ({
    title,
    whoIds: [],
    whoOthers: [],
    due: null,
    done: false,
    order: 10,
    ...extra,
  });
  await seedPeople(people, {
    'people/p-bupe': { name: 'Bupe Tembo', kind: 'member', familyId: null, phone: '0977000111' },
    'people/p-chanda': { name: 'Chanda Mulenga', kind: 'member', familyId: null, phone: '0966000222' },
    'plans/rally': {
      kind: 'event',
      fund: null,
      title: 'Youth Rally',
      date: addDays(today, 30),
      startTime: '09:00',
      endTime: '13:00',
      location: 'Church hall',
      description: 'Be strong and courageous',
      team: null,
      status: 'planning',
      open: false,
      show: { programme: 'everyone', tasks: 'team', budget: 'team' },
      members: { 'p-bupe': { name: 'Bupe Tembo', role: 'Helper', rights: [] } },
      memberIds: ['p-bupe'],
    },
    'plans/rally/tasks/prog': t('Order of service', { type: 'general', order: 1 }),
    'plans/rally/tasks/p1': t('Opening prayer', {
      parentId: 'prog',
      type: 'program',
      time: '09:00',
      d: { end: '09:10', mins: 10 },
      people: [who('p-chanda', 'Chanda Mulenga')],
      whoIds: ['p-chanda'],
      order: 1,
    }),
    'plans/rally/tasks/p2': t('Praise and worship', {
      parentId: 'prog',
      type: 'program',
      time: '09:10',
      d: { end: '09:40', mins: 30 },
      people: [who('p-mwila', 'Mwila Banda')],
      whoIds: ['p-mwila'],
      order: 2,
    }),
    'plans/rally/tasks/p3': t('Message', { parentId: 'prog', type: 'program', time: '09:40', d: {}, order: 3 }),
    'plans/rally/tasks/snd': t('Sound and equipment', { type: 'general', order: 2 }),
    'plans/rally/tasks/mic': t('Microphones ×3', {
      parentId: 'snd',
      type: 'purchase',
      d: { qty: 3, unit: 150 },
      budget: 450,
      due: addDays(today, 2),
      people: [who('p-bupe', 'Bupe Tembo')],
      whoIds: ['p-bupe'],
    }),
    'plans/rally/tasks/ush': t('Ushers at the door', {
      type: 'general',
      order: 3,
      d: { need: 3 },
      people: [who('p-chanda', 'Chanda Mulenga')],
      whoIds: ['p-chanda'],
    }),
  });
  await makeAdmin('pat@example.com', 'p-admin');
});

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
// Each step is spoken as well as captioned: the page waits for the voice to finish, and the
// moment each line starts is kept (cues.json), to lay the voice over the video afterwards.
const NARRATION = JSON.parse(readFileSync('scripts/planner-video-narration.json', 'utf8')) as Record<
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
const card = (page: Page, title: string) => page.getByTestId('card').filter({ hasText: title }).first();

test('record the Planner video', async ({ browser }, info) => {
  test.setTimeout(500_000);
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
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/?tab=planner');
  await expect(page.getByTestId('planner')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('plan-card')).toContainText('Youth Rally');
  await pause(page, 800);
  const trim = (Date.now() - started) / 1000;

  await say(page, 'intro');
  await tap(page, page.getByRole('button', { name: /^Order of service/ }).first(), 600);
  await say(page, 'open');
  await tap(page, page.getByRole('button', { name: /^Order of service/ }).first(), 500);

  // Add a card.
  await tap(page, page.getByRole('button', { name: /^Sound and equipment/ }).first(), 600);
  await say(page, 'add');
  await tap(page, page.getByRole('button', { name: '+ Add to Sound and equipment' }), 700);
  await page.getByRole('textbox', { name: 'New card name' }).pressSequentially('Hire sound system', { delay: 90 });
  await say(page, 'type');
  await tap(page, page.getByRole('button', { name: 'Add', exact: true }), 1200);
  await expect(card(page, 'Hire sound system')).toContainText('No hire amount');
  // Several in a row: Enter adds one and waits for the next.
  await tap(page, page.getByRole('button', { name: '+ Add to Sound and equipment' }), 600);
  const name = page.getByRole('textbox', { name: 'New card name' });
  await name.pressSequentially('Extension cables', { delay: 70 });
  await name.press('Enter');
  await pause(page, 500);
  await name.pressSequentially('Speaker stands', { delay: 70 });
  await say(page, 'more');
  await name.press('Enter');
  await pause(page, 600);
  await tap(page, page.getByRole('button', { name: 'Finished' }), 800);
  await say(page, 'tags');

  // Quick answers, then its page.
  await tap(page, card(page, 'Hire sound system').getByRole('button', { name: /^Hire sound system/ }), 700);
  await say(page, 'details');
  const quick = card(page, 'Hire sound system').getByTestId('quick');
  await quick.getByLabel('Who is responsible?').pressSequentially('Bupe Tembo', { delay: 80 });
  await quick.getByLabel('Who is responsible?').press('Enter');
  await say(page, 'person');
  await quick.getByLabel('Hire amount (K)').pressSequentially('1200', { delay: 120 });
  await quick.getByLabel('Hire amount (K)').blur();
  await quick.getByLabel('Day of use').fill(addDays(today, 30));
  await say(page, 'fill');
  await expect(card(page, 'Hire sound system')).toContainText('Balance K1,200');
  await say(page, 'red');
  await tap(page, page.getByRole('button', { name: 'Details for Hire sound system' }), 900);
  const pg = page.getByTestId('card-page');

  // A list inside the card.
  const listed = pg.locator('summary', { hasText: /^\s*List/ });
  await listed.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await pause(page, 800);
  await tap(page, listed, 600);
  await pg
    .getByLabel('Add to the list of Hire sound system')
    .pressSequentially('Mixer, Microphones, Cables', { delay: 60 });
  await pg.getByLabel('Add to the list of Hire sound system').press('Enter');
  await pause(page, 500);
  await tap(page, pg.getByTestId('checklist').getByRole('checkbox', { name: 'Mixer' }), 500);
  await say(page, 'list');

  // Ask the Treasury.
  const money = pg.getByTestId('money-request');
  await money.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await pause(page, 900);
  await say(page, 'ask');
  await tap(page, money.getByRole('button', { name: /^Request K/ }), 900);
  await tap(page, money.getByRole('button', { name: /^Sure\? Send/ }), 1400);
  await say(page, 'sent');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(page, 900);
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);
  await tap(page, card(page, 'Hire sound system').getByRole('button', { name: 'Mark done: Hire sound system' }), 900);
  await say(page, 'tick');

  // To sort out.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(page, 700);
  await tap(page, page.getByRole('button', { name: /^To sort out/ }), 1000);
  await say(page, 'sort');
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);

  // Programme.
  await tap(page, page.getByRole('button', { name: /^Options/ }), 700);
  await say(page, 'options');
  await tap(page, page.getByRole('button', { name: 'Programme ›' }), 1200);
  await say(page, 'programme');
  await tap(page, page.getByTestId('countdown').getByRole('button', { name: 'Start' }), 1500);
  await say(page, 'countdown');
  await pause(page, 1200);
  await tap(page, page.getByTestId('program-sheet').getByRole('button', { name: 'Cross out: Opening prayer' }), 1200);
  await say(page, 'tickprog');
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);

  // The money on one page, and how each person is getting on.
  await tap(page, page.getByRole('button', { name: /^Options/ }), 600);
  await tap(page, page.getByRole('button', { name: 'Budget ›' }), 1000);
  await say(page, 'budget');
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 800);
  await tap(page, page.getByRole('button', { name: /^Options/ }), 600);
  await tap(page, page.getByRole('button', { name: 'Check on jobs ›' }), 1000);
  await say(page, 'check');
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 800);

  // Reminders.
  await tap(page, page.getByRole('button', { name: /^Reminders/ }), 1200);
  await say(page, 'reminders');
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);
  // After the event: what was learned, and the same again.
  await tap(page, page.getByRole('button', { name: 'Details for Youth Rally' }), 900);
  const learn = page.getByTestId('plan-page').locator('summary', { hasText: 'what did we learn' });
  await learn.evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  await pause(page, 800);
  await tap(page, learn, 700);
  await say(page, 'again');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(page, 700);
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);
  // A helper's own jobs, seen as they see them.
  await page.getByRole('button', { name: /^Options/ }).click();
  await page.getByLabel('View as').selectOption({ label: 'Bupe Tembo' });
  await expect(page.getByTestId('my-job').first()).toBeVisible();
  await say(page, 'helper');
  await tap(page, page.getByTestId('my-job').first().locator('summary', { hasText: 'More' }), 700);
  await say(page, 'stuck');
  const want = page.getByTestId('wanted').first();
  await want.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await pause(page, 900);
  await say(page, 'wanted');
  await say(page, 'end');
  await pause(page, 600);

  await page.close();
  const file = await page.video()!.path();
  await ctx.close();
  // When each line is spoken, counted from where the video is trimmed to.
  writeFileSync(
    `${OUT}/cues.json`,
    JSON.stringify({ file, trim, cues: cues.map((c) => ({ ...c, at: c.at - trim })) }, null, 1),
  );
  console.log(`VIDEO ${file}\nTRIM ${trim.toFixed(2)}`);
  console.log(
    `ffmpeg -ss ${trim.toFixed(2)} -i "${file}" -an -c:v libx264 -crf 29 -preset slow -pix_fmt yuv420p -movflags +faststart planner.mp4`,
  );
});
