/**
 * Records the Planner how-to video (public/help/planner.mp4) from the real app, on the
 * emulators, with made-up names. Not part of the test run. To record it again:
 *
 *   npm run build:emulator && npm --prefix functions run build
 *   cp scripts/planner-video.spec.ts tests/e2e/zz-video.spec.ts
 *   VIDEO_OUT=/some/folder npx firebase emulators:exec --only auth,firestore,functions,storage \
 *     --project demo-hmmi "npx playwright test --trace off tests/e2e/zz-video.spec.ts"; rm tests/e2e/zz-video.spec.ts
 *
 * then turn the .webm it writes into the small mp4 (see the ffmpeg line printed at the end).
 */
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
      members: {},
      memberIds: [],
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
  });
  await makeAdmin('pat@example.com', 'p-admin');
});

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
async function say(page: Page, text: string, ms = 3200) {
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
  await pause(page, ms);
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
const smooth = (page: Page, y: number) => page.evaluate((v) => window.scrollBy({ top: v, behavior: 'smooth' }), y);

test('record the Planner video', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({
    ...devices['Pixel 7'],
    baseURL: info.project.use.baseURL,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT, size: { width: 780, height: 1688 } },
  });
  const started = Date.now();
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.goto('/?tab=planner');
  await expect(page.getByTestId('planner-tiles')).toBeVisible();
  await expect(page.getByTestId('plan-card')).toContainText('Youth Rally');
  await pause(page, 800);
  const trim = (Date.now() - started) / 1000;

  await say(page, 'The Planner: every event and project is a list of cards.', 3600);
  await say(page, 'The numbers at the top add up the money and how much is done.', 3600);
  await tap(page, page.getByRole('button', { name: /^Order of service/ }).first(), 600);
  await say(page, 'Tap a card’s name to open it. Cards sit inside cards.', 3600);
  await tap(page, page.getByRole('button', { name: /^Order of service/ }).first(), 500);

  // Add a card.
  await tap(page, page.getByRole('button', { name: /^Sound and equipment/ }).first(), 600);
  await say(page, 'To add something, tap “+ Add card” inside the card it belongs to.', 3400);
  await tap(page, card(page, 'Sound and equipment').getByRole('button', { name: '+ Add card' }).last(), 700);
  await page.getByRole('textbox', { name: 'New card name' }).pressSequentially('Hire sound system', { delay: 90 });
  await say(page, 'Type its name. The app guesses the type: this is a Hire.', 3400);
  await tap(page, page.getByRole('button', { name: 'Add', exact: true }), 1200);
  await expect(card(page, 'Hire sound system')).toContainText('Hire');
  await say(page, 'Yellow tags say what is still missing on a card.', 3400);

  // Details.
  await tap(page, card(page, 'Hire sound system').getByRole('button', { name: 'Details for Hire sound system' }), 900);
  await say(page, 'Details asks only what this kind of card needs.', 3200);
  const pg = page.getByTestId('card-page');
  await pg.getByLabel('Add the person responsible').pressSequentially('Bupe Tembo', { delay: 80 });
  await pg.getByLabel('Add the person responsible').press('Enter');
  await say(page, 'Choose who is responsible from the church roll.', 3200);
  await smooth(page, 300);
  await pg.getByLabel('Hire amount (K)').pressSequentially('1200', { delay: 120 });
  await pg.getByLabel('Hire amount (K)').blur();
  await pg.getByLabel('Day of use').fill(addDays(today, 30));
  await pg.getByLabel('Day of use').blur();
  await say(page, 'Fill in the amount and the day. The yellow tags go away.', 3600);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(page, 1000);
  await expect(pg.locator('.pills').first()).toContainText('Balance K1,200');
  await say(page, 'Red shows the money still owed on the card.', 3200);

  // Ask the Treasury.
  await smooth(page, 700);
  await pause(page, 900);
  const money = pg.getByTestId('money-request');
  await say(page, 'Need the money? Ask the Treasury from the card.', 3200);
  await tap(page, money.getByRole('button', { name: /^Request K/ }), 1400);
  await say(page, 'It goes to Approvals. Once the Treasury pays, the card shows it paid.', 4200);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(page, 900);
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);
  await tap(page, card(page, 'Hire sound system').getByRole('button', { name: 'Mark done: Hire sound system' }), 900);
  await say(page, 'Tick a card when it is done.', 3000);

  // Programme.
  await tap(page, page.getByRole('button', { name: 'Programme ›' }), 1200);
  await say(page, 'Programme: the order of service, in time order. Print it from here.', 4000);
  await tap(page, page.getByTestId('countdown').getByRole('button', { name: 'Start' }), 1500);
  await say(page, 'On the night, start the countdown for the item running.', 3600);
  await pause(page, 1200);
  await tap(page, page.getByTestId('program-sheet').getByRole('button', { name: 'Cross out: Opening prayer' }), 1200);
  await say(page, 'Tick an item off when it is done. The next one starts.', 3800);
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);

  // Reminders.
  await tap(page, page.getByRole('button', { name: /^Reminders/ }), 1200);
  await say(page, 'Reminders lists the dates coming up, with a WhatsApp message ready.', 4200);
  await tap(page, page.getByRole('button', { name: /^← Back to planner/ }), 900);
  await say(page, 'Tap the “?” at the top of any page for help.', 3600);
  await pause(page, 600);

  await page.close();
  const file = await page.video()!.path();
  await ctx.close();
  console.log(`VIDEO ${file}\nTRIM ${trim.toFixed(2)}`);
  console.log(
    `ffmpeg -ss ${trim.toFixed(2)} -i "${file}" -an -c:v libx264 -crf 29 -preset slow -pix_fmt yuv420p -movflags +faststart planner.mp4`,
  );
});
