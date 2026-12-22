import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, roll, seedPeople, openTab } from './helpers';

// A meeting held every day, so the tests do not depend on which weekday they run.
const MEETINGS = { meetings: [{ name: 'Test Meeting', slug: 'test-meeting', days: [0, 1, 2, 3, 4, 5, 6] }] };

test.beforeAll(async () => {
  await seedPeople({ ...roll(), 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' }, { 'config/meetings': MEETINGS });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
});

async function openCheckIn(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await openTab(page, 'Check-In');
  await expect(page.getByTestId('row').first()).toBeVisible();
}

const row = (page: Page, name: string) => page.getByTestId('row').filter({ hasText: name });

test('on a slow phone, Check-In after Home never shows a partial roll', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  // Home reads the usher's own record first, so the phone's copy holds one person.
  await page.getByRole('heading', { level: 2 }).waitFor();
  await page.waitForTimeout(1500);
  await openTab(page, 'Check-In');
  const seen: number[] = [];
  // For two seconds at least, and until the roll has come (a busy computer takes longer).
  for (let i = 0; i < 40 || (i < 300 && !seen.at(-1)); i++) {
    seen.push(await page.getByTestId('row').count());
    await page.waitForTimeout(50);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // Nothing, then everyone: never a handful.
  expect(seen.filter((n) => n > 0 && n < 140)).toEqual([]);
  expect(seen.at(-1)).toBeGreaterThan(140);
});

test('an usher checks people in, marks someone away and adds a visitor', async ({ page }) => {
  await openCheckIn(page);
  await expect(page.getByRole('heading', { name: 'To check in (145)' })).toBeVisible();

  await page.getByPlaceholder('Search name…').fill('Grace Banda 0');
  await row(page, 'Grace Banda 0').getByRole('button', { name: 'Check in Grace Banda 0' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Grace Banda 0 checked in' })).toBeVisible();
  await expect(page.getByTestId('here-count')).toHaveText('1');

  // Undo needs a second tap, as in Version 55.
  await row(page, 'Grace Banda 0')
    .getByRole('button', { name: /checked in/ })
    .click();
  await row(page, 'Grace Banda 0')
    .getByRole('button', { name: /Tap again to undo/ })
    .click();
  await expect(page.getByTestId('here-count')).toHaveText('0');

  await page.getByPlaceholder('Search name…').fill('Joseph Banda 1');
  await row(page, 'Joseph Banda 1').getByRole('button', { name: 'Away' }).click();
  await page.getByRole('dialog').getByText('Sick').click();
  await page.getByRole('dialog').getByLabel('Note (optional)').fill('In hospital');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByPlaceholder('Search name…').fill('');
  await expect(page.getByRole('heading', { name: 'Away today (1)' })).toBeVisible();
  await expect(row(page, 'Joseph Banda 1')).toContainText('Sick today — In hospital');

  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  await page.getByRole('dialog').getByLabel('First name').fill('Chipo');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Welcome, Chipo! Checked in.' })).toBeVisible();
  await expect(row(page, 'Chipo')).toContainText('Visitor');
  await expect(page.getByTestId('here-count')).toHaveText('1');

  // Everything reached the database: the header dot shows nothing waiting.
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/);
});

// A 2 x 2 PNG, standing in for a photo from the phone's camera.
const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
);

test('an usher records more details, a portrait and requests for a visitor', async ({ page }) => {
  await openCheckIn(page);
  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('First name').fill('Mwila');
  await d.getByLabel('Last name (optional)').fill('Mwansa');
  await d.getByText('More details').click();
  await d.getByLabel('Email').fill('Mwila.Mwansa@example.com');
  await d.getByLabel('Date of birth').fill('2009-05-01');
  await d.getByLabel('Occupation or school').fill('Nurse');
  await d.getByLabel('Employer (optional)').fill('Solwezi General Hospital');
  await d.getByLabel('Qualifications (optional)').fill('Diploma in Nursing');
  await d.getByLabel('Town or area').fill('Kabwe');
  await d.getByLabel('Home church').fill('Kabwe Central SDA');
  await d.getByText('Come to stay').click();
  await d.getByRole('radiogroup', { name: 'Baptized?' }).getByText('No', { exact: true }).click();
  await d.getByLabel('Would like to be baptized').check();
  await d.locator('input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PHOTO });
  await expect(d.getByRole('img', { name: 'Portrait preview' })).toBeVisible();
  await d.getByLabel('Prayer request').fill('For my mother in hospital');
  await d.getByLabel('Confidential (Elders only)').check();
  await d.getByLabel('Would like a visit').check();
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Welcome, Mwila Mwansa! Checked in. Requests passed on.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 15_000,
  });

  const person = (await readAll('people')).find((p) => p.data.name === 'Mwila Mwansa');
  expect(person).toBeTruthy();
  const [profile] = await readAll(`people/${person!.id}/private`);
  expect(profile.data).toMatchObject({
    email: 'mwila.mwansa@example.com',
    birthDate: '2009-05-01',
    occupation: 'Nurse',
    employer: 'Solwezi General Hospital',
    qualifications: 'Diploma in Nursing',
    comingFrom: 'Kabwe',
    homeChurch: 'Kabwe Central SDA',
    staying: 'staying',
    baptized: 'no',
    wantsBaptism: true,
  });
  const [photo] = await readAll(`people/${person!.id}/photo`);
  expect(String(photo.data.dataUrl)).toMatch(/^data:image\/jpeg;base64,/);
  const asks = (await readAll('careRequests')).filter((r) => r.data.personId === person!.id);
  expect(asks.map((r) => [r.data.kind, r.data.private]).sort()).toEqual([
    ['prayer', true],
    ['visit', false],
  ]);
});

test('check-ins made offline wait on the phone and are sent when the signal returns', async ({ page, context }) => {
  await openCheckIn(page);
  await context.setOffline(true);
  await page.getByPlaceholder('Search name…').fill('Mary Banda 2');
  await row(page, 'Mary Banda 2').getByRole('button', { name: 'Check in Mary Banda 2' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'saved on this phone' })).toBeVisible();
  await expect(row(page, 'Mary Banda 2').getByTestId('pending')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).toContainText('1');

  await context.setOffline(false);
  await expect(row(page, 'Mary Banda 2')).toContainText('✓', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 20_000,
  });
});

test('Check-In opens offline in under a second (Phase 1 gate)', async ({ page, context }) => {
  await openCheckIn(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready));
  await page.reload();
  await expect(page.getByTestId('row').first()).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('row').first()).toBeVisible();
  const ms = await page.evaluate(() => performance.now());
  console.log(`Offline cold start to a usable Check-In: ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(1000);
  // 143 people, the admin, the usher and the two visitors added by the earlier tests.
  await expect(page.getByTestId('row')).toHaveCount(147);
  await context.setOffline(false);
});

test('an Elder applies a late change from the Conflicts list', async ({ page }) => {
  const late = '2026-01-03~test-meeting';
  await seedPeople(
    { 'p-admin': 'Pat Admin', p001: 'Joseph Banda 1' },
    {
      'config/meetings': MEETINGS,
      'conflicts/op-late': {
        path: `attendance/${late}_p001`,
        data: {
          serviceId: late,
          serviceDate: '2026-01-03',
          meeting: 'Test Meeting',
          personId: 'p001',
          state: 'present',
          reason: null,
          note: null,
        },
        label: 'Check in Joseph Banda 1',
        by: 'u-someone',
        device: 'web-usher',
        tapAt: new Date('2026-01-05T08:00:00Z'),
        createdAt: new Date('2026-01-05T08:00:00Z'),
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('pat@example.com'),
  );
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('heading', { name: 'Late changes to review (1)' })).toBeVisible();
  await expect(page.getByText('Check in Joseph Banda 1')).toBeVisible();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('heading', { name: 'Late changes to review (0)' })).toBeVisible();
  // The Elder's write was accepted: nothing waits or needs attention.
  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: 'Changes on this phone' }).getByRole('img')).toHaveAccessibleName(
    'Up to date',
  );
});

test('an usher adds an activity not in the list and takes attendance for it', async ({ page }) => {
  await openCheckIn(page);
  await page.getByRole('combobox').first().selectOption('+ Add an activity…');
  const d = page.getByRole('dialog', { name: 'Add an activity' });
  await d.getByLabel('Activity').fill('Brick piling');
  await d.getByLabel('Starts').fill('09:00');
  await d.getByLabel('Ends').fill('16:00');
  await d.getByRole('button', { name: 'Add and take attendance' }).click();
  await expect(page.getByRole('combobox').first()).toHaveValue(/^act:/);
  await expect(page.getByRole('combobox').first().locator('option:checked')).toHaveText('Brick piling · 09:00–16:00');
  await page.getByRole('button', { name: 'Check in Joseph Banda 1' }).click();
  await expect(page.getByTestId('here-count')).toHaveText('1');

  await expect
    .poll(async () =>
      (await readAll('attendance'))
        .filter((r) => String(r.data.serviceId).endsWith('~brick-piling'))
        .map((r) => [r.data.meeting, r.data.state]),
    )
    .toEqual([['Brick piling', 'present']]);
  expect((await readAll('activities')).map((a) => [a.data.name, a.data.startTime, a.data.endTime])).toContainEqual([
    'Brick piling',
    '09:00',
    '16:00',
  ]);

  // The Register lists it with the activities.
  await openTab(page, 'Register');
  await page.getByRole('combobox').first().selectOption({ label: 'Brick piling' });
  await expect(page.getByTestId('week-total').last()).toHaveText(/^1\//);
});

test('an usher adds someone known only as Bana Ruth, without checking her in, and finds her by that', async ({
  page,
}) => {
  await openCheckIn(page);
  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Form of address').selectOption('Bana');
  await d.getByLabel('Child’s name').fill('ruth');
  await expect(d.getByTestId('known-as')).toContainText('Known as Bana Ruth');
  await d.getByLabel(/Check them in to today/).uncheck();
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Welcome, Bana Ruth!' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Checked in' })).toHaveCount(0);

  // Someone with their own name and how they are known: found by either.
  await page.getByRole('button', { name: '+ Member / Visitor' }).click();
  await d.getByLabel('First name').fill('Agnes');
  await d.getByLabel('Last name (optional)').fill('Tembo');
  await d.getByLabel('Form of address').selectOption('Bashi');
  await d.getByLabel('Form of address').selectOption('Sr');
  await d.getByLabel('Name used').fill('Agnes');
  await d.getByLabel(/Check them in to today/).uncheck();
  await d.getByRole('button', { name: 'Save' }).click();
  await page.getByPlaceholder('Search name…').fill('sr agnes');
  await expect(page.getByTestId('row').filter({ hasText: 'Agnes Tembo' })).toContainText('· Sr Agnes');

  await expect
    .poll(async () =>
      (await readAll('people'))
        .filter((p) => ['Bana Ruth', 'Agnes Tembo'].includes(String(p.data.name)))
        .map((p) => [p.data.name, p.data.knownAs ?? null])
        .sort(),
    )
    .toEqual([
      ['Agnes Tembo', 'Sr Agnes'],
      ['Bana Ruth', null],
    ]);
  // Nobody was marked present.
  const ids = (await readAll('people'))
    .filter((p) => ['Bana Ruth', 'Agnes Tembo'].includes(String(p.data.name)))
    .map((p) => p.id);
  expect((await readAll('attendance')).filter((a) => ids.includes(String(a.data.personId)))).toEqual([]);
});

test('an usher fills in a missing phone number at the door', async ({ page }) => {
  await openCheckIn(page);
  await page.getByRole('button', { name: /numbers missing/ }).click();
  const list = page.getByRole('dialog', { name: /Phone numbers missing/ });
  await list.getByLabel('Search name').fill('Joseph Banda 1');
  await expect(list.getByTestId('phone-row')).toHaveCount(1);
  await list.getByLabel('Phone number for Joseph Banda 1').fill('0977');
  await list.getByRole('button', { name: "Save Joseph Banda 1's number" }).click();
  await expect(list.getByRole('alert')).toContainText('too short');
  await list.getByLabel('Phone number for Joseph Banda 1').fill('0977 555666');
  await list.getByRole('button', { name: "Save Joseph Banda 1's number" }).click();
  await expect(list.getByText('✓ 0977 555666')).toBeVisible();
  await expect
    .poll(async () => (await readAll('people')).find((p) => p.id === 'p001')!.data.phone, { timeout: 15_000 })
    .toBe('0977 555666');
  const history = await readAll('people/p001/history');
  expect(history.map((h) => h.data)).toContainEqual(expect.objectContaining({ field: 'phone', to: '0977 555666' }));
});

test('on a day with no service, Check-In shows the next service and the last one', async ({ page }) => {
  const now = Date.now() + 2 * 3_600_000;
  const day = (n: number) => new Date(now + n * 86_400_000).toISOString().slice(0, 10);
  const last = `${day(-1)}~sabbath-service`;
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher' },
    {
      'config/meetings': {
        meetings: [
          { name: 'Sabbath Service', slug: 'sabbath-service', days: [new Date(`${day(-1)}T12:00:00Z`).getUTCDay()] },
          { name: 'Radio Programme', slug: 'radio-programme', days: [new Date(`${day(0)}T12:00:00Z`).getUTCDay()] },
          { name: 'Youth Meeting', slug: 'youth-meeting', days: [] },
        ],
      },
      [`attendance/${last}_p-admin`]: {
        serviceId: last,
        serviceDate: day(-1),
        meeting: 'Sabbath Service',
        personId: 'p-admin',
        state: 'present',
      },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(() =>
    (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn('uma@example.com'),
  );
  await openTab(page, 'Check-In');
  // The radio programme is on today, but nobody is checked in to it.
  await expect(page.getByRole('heading', { name: 'No service today' })).toBeVisible();
  await expect(page.locator('option', { hasText: 'Radio' })).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/quiet.png`, scale: 'css' });
  await expect(page.getByTestId('next-service')).toContainText('Sabbath Service');
  await expect(page.getByTestId('last-service')).toContainText('1 came');
  await page.getByRole('button', { name: 'See the Register' }).click();
  await expect(page.getByRole('heading', { name: 'Register', level: 1 })).toBeVisible();
  // A department meeting today: one tap opens the roll for it.
  await openTab(page, 'Check-In');
  await page.getByRole('button', { name: 'Youth Meeting' }).click();
  await expect(page.getByTestId('row').first()).toBeVisible();
  // Nothing scheduled: the page asks for the programme's name, and opens the roll for it.
  await page.reload();
  await page.getByLabel(/No programme is scheduled for today/).fill('Brick piling');
  await page.getByRole('button', { name: 'Take attendance' }).click();
  await expect(page.getByTestId('row').first()).toBeVisible();
  await expect(page.locator('option:checked', { hasText: 'Brick piling' })).toHaveCount(1);
  // From then on it is the day's programme, and nothing is asked.
  await page.reload();
  await expect(page.getByTestId('row').first()).toBeVisible();
  await expect(page.locator('option:checked', { hasText: 'Brick piling' })).toHaveCount(1);
});
