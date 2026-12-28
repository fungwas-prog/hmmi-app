import { expect, test, type Locator, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople, openTab } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-tina': 'Tina Treasurer', 'p-uma': 'Uma Usher', 'p-eli': 'Eli Elder' },
    {
      'people/p-ann': { name: 'Ann Banda', kind: 'member', familyId: 'f-banda', phone: '0977 123456' },
      'people/p-ben': { name: 'Ben Banda', kind: 'member', familyId: 'f-banda', phone: null },
      'families/f-banda': { name: 'Banda family' },
      'activities/plan-o1': {
        name: 'Overnight Prayer',
        slug: 'plan-o1',
        date: '2026-12-10',
        startTime: '19:00',
        endTime: '05:00',
        planId: 'o1',
      },
      'people/p-ruth': { name: 'Ruth Annan', kind: 'member', familyId: null, phone: null },
      'people/p-m1': { name: 'Manase Mwansa', kind: 'member', familyId: null, phone: '0966 000111' },
      'people/p-m2': { name: 'Manase Mwansa', kind: 'member', familyId: 'f-banda', phone: null },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'tina@example.com', 'p-tina', ['treasurer']);
  await grant('pat@example.com', 'uma@example.com', 'p-uma', ['usher']);
  await grant('pat@example.com', 'eli@example.com', 'p-eli', ['elder']);
  await grant('pat@example.com', 'ruth@example.com', 'p-ruth', ['member']);
});

/**
 * Presses a button in a dialog's sticky Save/Cancel bar. Playwright's own click scrolls
 * the dialog first, which shifts the sticky bar under its pointer; a tap does not.
 */
const press = (button: Locator) => button.dispatchEvent('click');

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

async function view(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: 'Parts of Finance' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
}

test('the Treasury records receipts and a collection; a second Treasurer approves or voids', async ({
  page,
  browser,
}, info) => {
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await view(page, 'Receipts');

  // A member's tithe, then a visitor's offering: the form stays open for the next person.
  await page.getByRole('button', { name: '+ Receipt' }).click();
  const dlg = page.getByRole('dialog', { name: 'New receipt' });
  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Ann Banda');
  await dlg.getByLabel('Category').selectOption('Tithes');
  // Named, as the test may run on a day with no service.
  await dlg.getByLabel('Service or programme').selectOption('Sabbath Service');
  await dlg.getByLabel('Amount (K)').fill('150');
  await press(dlg.getByRole('button', { name: 'Save receipt' }));
  await expect(dlg.getByRole('status')).toContainText(/Receipt R\d{4}-\w{5} for Ann Banda saved · K 150\.00/);
  await expect(dlg.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /wa\.me\/260977123456/);

  await dlg.getByLabel("Giver (a member, or type a visitor's name)").fill('Visiting Friend');
  await dlg.getByLabel('Category').selectOption('General Offering');
  await dlg.getByLabel('Amount (K)').fill('20');
  await press(dlg.getByRole('button', { name: 'Save receipt' }));
  await expect(dlg.getByRole('status')).toContainText('for Visiting Friend saved · K 20.00');

  // A family that gives its tithe together.
  await dlg.getByLabel('Category').selectOption('Tithes');
  await dlg.getByRole('radio', { name: 'Whole family' }).check();
  await dlg.getByRole('combobox', { name: 'Family', exact: true }).selectOption({ label: 'Banda family' });
  await dlg.getByLabel('Amount (K)').fill('500');
  await dlg.getByLabel('Amount (K)').press('Enter');
  await expect(dlg.getByRole('status')).toContainText('for Banda family saved · K 500.00');
  await press(dlg.getByRole('button', { name: 'Done' }));

  // The counted offering, by two people.
  await page.getByRole('button', { name: '+ Collection' }).click();
  const col = page.getByRole('dialog', { name: 'New collection (counted offering)' });
  await col.getByLabel('Service or programme').selectOption('Sabbath Service');
  await col.getByLabel('Amount (K)').fill('1,250.50');
  await col.getByLabel('Counted by').fill('Tina Treasurer');
  await col.getByLabel('Verified by').fill('Tina Treasurer');
  await press(col.getByRole('button', { name: 'Save collection' }));
  await expect(col.getByRole('alert')).toHaveText('The person who verifies should not be the one who counted');
  await col.getByLabel('Verified by').fill('Ben Banda');
  await press(col.getByRole('button', { name: 'Save collection' }));
  await expect(page.getByRole('status').last()).toContainText('saved · K 1,250.50');

  await expect(page.getByTestId('income')).toHaveText('K 1,920.50');
  await expect(page.getByTestId('entry')).toHaveCount(4);
  await expect(page.getByText('Waiting to be confirmed', { exact: true })).toHaveCount(4);
  await expect(page.getByRole('button', { name: '✓ Approve' })).toHaveCount(0);
  await expect.poll(async () => (await readAll('contributions')).length).toBe(4);
  // Whoever recorded an entry may void it while it still waits (never approve it).
  await expect(page.getByRole('button', { name: 'Void my entry…' })).toHaveCount(4);

  // A second Treasurer (an Admin) reviews them.
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const pat = await ctx.newPage();
  await signIn(pat, 'pat@example.com');
  await openTab(pat, 'Finance');
  await view(pat, 'Receipts');
  await expect(pat.getByText('4 entries are waiting to be confirmed.')).toBeVisible();
  await pat.getByTestId('entry').filter({ hasText: 'Ann Banda' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect(pat.getByTestId('entry').filter({ hasText: 'Ann Banda' }).getByText('✓ Approved')).toBeVisible();
  await pat.getByTestId('entry').filter({ hasText: 'Visiting Friend' }).getByRole('button', { name: 'Void…' }).click();
  const v = pat.getByRole('dialog', { name: /^Void R/ });
  await v.getByRole('textbox').fill('Entered twice');
  await press(v.getByRole('button', { name: 'Void it' }));
  await expect(pat.getByText('Voided: Entered twice')).toBeVisible();
  await expect(pat.getByTestId('income')).toHaveText('K 1,900.50');

  // Giving for the year: the family once, the member on her own.
  await pat.getByRole('button', { name: 'Giving by family / person' }).click();
  await expect(pat.getByRole('row', { name: /Banda family/ })).toContainText('K 500.00');
  await expect(pat.getByRole('row', { name: /Ann Banda/ })).toContainText('K 150.00');
  await expect(pat.getByRole('row', { name: /Visiting Friend/ })).toHaveCount(0);

  // Tina sees the reviews.
  await expect(page.getByTestId('income')).toHaveText('K 1,900.50');
  const stored = await readAll('contributions');
  expect(stored.map((d) => d.data.status).sort()).toEqual(['approved', 'pending', 'pending', 'rejected']);
  await pat.getByRole('button', { name: 'Giving by family / person' }).click();
  await ctx.close();
});

test('a pledge, and a receipt towards it once a second Treasurer approves it', async ({ page, browser }, info) => {
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await view(page, 'Pledges');
  await page.getByRole('button', { name: '+ Pledge' }).click();
  const dlg = page.getByRole('dialog', { name: 'New pledge' });
  await dlg.getByLabel('Who promised it (a member, or a name)').fill('Bwalya Mulenga');
  await dlg.getByLabel('Amount promised (K)').fill('500');
  await dlg.getByRole('button', { name: 'Save pledge' }).click();
  const pledge = page.getByTestId('pledge').filter({ hasText: 'Bwalya Mulenga' });
  await expect(pledge).toContainText('Promised K 500.00');

  await view(page, 'Receipts');
  await page.getByRole('button', { name: '+ Receipt' }).click();
  const r = page.getByRole('dialog', { name: 'New receipt' });
  await r.getByLabel("Giver (a member, or type a visitor's name)").fill('Bwalya Mulenga');
  await r.getByLabel('Service or programme').selectOption('Not given at a gathering');
  await r.getByLabel('Amount (K)').fill('200');
  await r.getByTestId('receipt-pledge').selectOption({ index: 1 });
  await r.getByRole('button', { name: 'Save receipt' }).click();
  await expect(r.getByRole('status')).toContainText('saved');
  await r.getByRole('button', { name: 'Done' }).click();

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
  const pat = await ctx.newPage();
  await signIn(pat, 'pat@example.com');
  await openTab(pat, 'Finance');
  await view(pat, 'Receipts');
  await pat
    .getByTestId('entry')
    .filter({ hasText: 'Bwalya Mulenga' })
    .getByRole('button', { name: '✓ Approve' })
    .click();
  await view(pat, 'Pledges');
  await expect(pat.getByTestId('pledge').filter({ hasText: 'Bwalya Mulenga' })).toContainText(
    'K 200.00 of K 500.00 received',
  );
  await view(pat, 'Overview');
  await expect(pat.getByTestId('tile-promised')).toContainText('K 300.00', { timeout: 20_000 });
  await ctx.close();
});

test('ushers do not see Finance', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Finance' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('button', { name: 'Finance' })).toHaveCount(0);
});

test('the giver is chosen from the address book, and the form says who it found', async ({ page }) => {
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await page.getByRole('navigation', { name: 'Parts of Finance' }).getByRole('button', { name: 'Receipts' }).click();
  await page.getByRole('button', { name: '+ Receipt' }).click();
  const dlg = page.getByRole('dialog', { name: 'New receipt' });
  const giver = dlg.getByLabel("Giver (a member, or type a visitor's name)");
  const amount = dlg.getByLabel('Amount (K)');
  await expect(dlg.getByRole('listbox')).toHaveCount(0);

  // A few letters: the matching people drop down, names that start with them first.
  await giver.fill('ann');
  const list = dlg.getByRole('listbox', { name: 'People in the address book' });
  await expect(list.getByRole('option')).toHaveText([/Ann Banda/, /Ruth Annan/]);
  await expect(dlg.getByTestId('person-visitor')).toContainText('Choose someone from the list');
  // Choosing one fills the name and says it is in the address book (with the family).
  await list
    .getByRole('option', { name: /Ann Banda/ })
    .getByRole('button')
    .click();
  await expect(giver).toHaveValue('Ann Banda');
  await expect(dlg.getByTestId('person-found')).toContainText('In the address book: Banda family');
  await expect(dlg.getByRole('listbox')).toHaveCount(0);
  await dlg.getByLabel('Service or programme').selectOption('Sabbath Service');
  await amount.fill('50');
  await dlg.getByRole('button', { name: 'Save receipt' }).dispatchEvent('click');
  await expect(dlg.getByRole('status')).toContainText('for Ann Banda saved');
  // The form is ready for the next person.
  await expect(giver).toHaveValue('');
  await expect(giver).toBeFocused();

  // By keyboard, and by the end of a phone number.
  await giver.fill('Rut');
  await giver.press('ArrowDown');
  await giver.press('Enter');
  await expect(giver).toHaveValue('Ruth Annan');
  await giver.fill('0111');
  await expect(list.getByRole('option')).toHaveText([/Manase Mwansa/]);

  // Two people with one name: the form will not guess.
  await giver.fill('Manase Mwansa');
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(dlg.getByTestId('person-ambiguous')).toBeVisible();
  await amount.fill('20');
  await dlg.getByRole('button', { name: 'Save receipt' }).dispatchEvent('click');
  await expect(dlg.getByText('More than one person has that name: choose')).toBeVisible();
  // The list is open again for choosing.
  await expect(giver).toBeFocused();
  await list
    .getByRole('option', { name: /p-m2|Banda family/ })
    .getByRole('button')
    .click();
  await expect(dlg.getByTestId('person-found')).toBeVisible();

  // A name not in the address book is a visitor, and the form says so.
  await giver.fill('Visiting Stranger');
  await expect(dlg.getByTestId('person-visitor')).toContainText('Not in the address book');
  await amount.fill('10');
  await dlg.getByRole('button', { name: 'Save receipt' }).dispatchEvent('click');
  await expect(dlg.getByRole('status')).toContainText('for Visiting Stranger saved');

  // Saved on the phone first, then sent.
  await expect
    .poll(async () => (await readAll('contributions')).filter((d) => d.data.giverName === 'Visiting Stranger').length)
    .toBe(1);
  const stored = (await readAll('contributions')).map((d) => d.data);
  const by = (name: string, amount: number) => stored.find((d) => d.giverName === name && d.amount === amount);
  expect(by('Ann Banda', 50)).toMatchObject({ personId: 'p-ann' });
  expect(by('Visiting Stranger', 10)?.personId ?? null).toBeNull();
  expect(stored.filter((d) => d.giverName === 'Manase Mwansa').map((d) => d.personId)).toEqual([]);
});

test('an Elder, or a witness named on it, confirms a collection from last week; a double is flagged', async ({
  page,
  browser,
}, info) => {
  const shots = process.env.SHOTS;
  await signIn(page, 'tina@example.com');
  await openTab(page, 'Finance');
  await view(page, 'Receipts');
  // The last Sabbath but this week's.
  const ago = 8 + ((new Date(Date.now() - 8 * 86_400_000).getUTCDay() + 1) % 7);
  const lastWeek = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const collect = async (amount: string) => {
    await page.getByRole('button', { name: '+ Collection' }).click();
    const col = page.getByRole('dialog', { name: 'New collection (counted offering)' });
    // The service follows the date entered, not today.
    await col.getByLabel('Date').fill('2026-12-09');
    await expect(col.getByLabel('Service')).toHaveValue('Midweek Service');
    await col.getByLabel('Date').fill('2026-12-05');
    await expect(col.getByLabel('Service')).toHaveValue('Sabbath Service');
    await col.getByLabel('Date').fill(lastWeek);
    await col.getByLabel('Amount (K)').fill(amount);
    await col.getByLabel('Counted by').fill('Ruth Annan');
    await col.getByLabel('Verified by').fill('Someone Else');
    await expect(col.getByTestId('not-on-roll')).toContainText('Someone Else');
    await press(col.getByRole('button', { name: 'Save collection' }));
    await expect(col).toHaveCount(0);
  };
  await collect('174');
  // The same again: the app stops her, and she says it is different money.
  await page.getByRole('button', { name: '+ Collection' }).click();
  const again = page.getByRole('dialog', { name: 'New collection (counted offering)' });
  await again.getByLabel('Date').fill(lastWeek);
  await again.getByLabel('Amount (K)').fill('174');
  await again.getByLabel('Counted by').fill('Ruth Annan');
  await again.getByLabel('Verified by').fill('Someone Else');
  await press(again.getByRole('button', { name: 'Save collection' }));
  await expect(again.getByTestId('double')).toContainText('recorded by you');
  await expect(again.getByRole('button', { name: 'It is different money: save it' })).toBeInViewport({ ratio: 1 });
  await expect(again.getByTestId('double')).toContainText('It needs someone else to approve it');
  if (shots) await page.screenshot({ path: `${shots}/double-mine.png`, scale: 'css' });
  await again.getByRole('button', { name: 'It is different money: save it' }).click();
  await expect(again).toHaveCount(0);
  await collect('88');
  await collect('91');
  // From another week, yet in sight at once; her own, so nothing to approve.
  const old = page.getByTestId('waiting-elsewhere');
  await expect(old.getByTestId('entry')).toHaveCount(4);
  await expect(old.getByRole('button', { name: '✓ Approve' })).toHaveCount(0);
  await expect
    .poll(async () => (await readAll('contributions')).filter((d) => d.data.date === lastWeek).length)
    .toBe(4);

  const open = async (email: string) => {
    const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await signIn(p, email);
    return p;
  };
  // A member named as counting it: told on Home, and sees only what they witnessed.
  const ruth = await open('ruth@example.com');
  await ruth
    .getByTestId('waiting')
    .getByRole('button', { name: /4 amounts received to confirm/ })
    .click();
  const cards = ruth.getByTestId('to-confirm');
  await expect(cards).toHaveCount(3);
  if (shots) await ruth.screenshot({ path: `${shots}/ruth.png`, fullPage: true });
  await cards.filter({ hasText: 'K 88.00' }).getByRole('button', { name: '✓ Confirm the amount' }).click();
  await expect(ruth.getByTestId('money-in').getByRole('status')).toContainText('confirmed: K 88.00');
  await expect(cards).toHaveCount(2);

  // The Elder: the two alike are one card, confirmed once. No giver's name anywhere.
  const eli = await open('eli@example.com');
  await openTab(eli, 'Approvals');
  const box = eli.getByTestId('money-in');
  const alike = box.getByTestId('to-confirm').filter({ hasText: 'K 174.00' });
  await expect(alike).toHaveCount(1);
  await expect(alike).toContainText('The same amount is entered twice');
  await expect(box).not.toContainText(/Ann Banda|Banda family|Visiting|Bwalya/);
  if (shots) await eli.screenshot({ path: `${shots}/eli.png`, fullPage: true });
  await alike.getByRole('button', { name: '✓ Yes: confirm it once' }).click();
  await expect(box.getByRole('status')).toContainText('confirmed: K 174.00, counted once');
  await expect(alike).toHaveCount(0);

  // The second Treasurer enters what is already there: asked to approve it instead.
  const pat = await open('pat@example.com');
  await openTab(pat, 'Finance');
  await view(pat, 'Receipts');
  await expect(pat.getByTestId('waiting-elsewhere').getByTestId('entry')).toHaveCount(1);
  await pat.getByRole('button', { name: '+ Collection' }).click();
  const col = pat.getByRole('dialog', { name: 'New collection (counted offering)' });
  await col.getByLabel('Date').fill('2026-12-05');
  await col.getByLabel('Service').selectOption('Midweek Service');
  await expect(col.getByTestId('service-hint')).toContainText('that day is the Sabbath Service');
  await expect(col.getByTestId('service-hint')).toBeInViewport({ ratio: 1 });
  if (shots) await pat.screenshot({ path: `${shots}/hint.png`, scale: 'css' });
  await col.getByRole('button', { name: 'Use Sabbath Service' }).click();
  await expect(col.getByLabel('Service')).toHaveValue('Sabbath Service');
  // An overnight from the Planner is the programme of its own night, and of the morning after.
  for (const d of ['2026-12-10', '2026-12-11']) {
    await col.getByLabel('Date').fill(d);
    await expect(col.getByLabel('Service or programme')).toHaveValue('Overnight Prayer');
  }
  await expect(col.getByLabel('Programme name')).toHaveCount(0);
  // Nothing on a Sunday: its name is asked for, or the last service offered.
  await col.getByLabel('Date').fill('2026-12-06');
  await expect(col.getByLabel('Programme name')).toHaveValue('');
  if (shots) await pat.screenshot({ path: `${shots}/programme.png`, scale: 'css' });
  await col.getByLabel('Amount (K)').fill('5');
  await col.getByLabel('Counted by').fill('Ruth Annan');
  await col.getByLabel('Verified by').fill('Pat Admin');
  await col.getByRole('button', { name: 'Save collection' }).click();
  await expect(col).toBeVisible();
  await col.getByRole('button', { name: 'Sabbath Service, Saturday 5 December' }).click();
  await expect(col.getByLabel('Date')).toHaveValue('2026-12-05');
  await expect(col.getByLabel('Service or programme')).toHaveValue('Sabbath Service');
  await pat.keyboard.press('Escape');
  await pat.getByRole('button', { name: '+ Collection' }).click();
  await col.getByLabel('Date').fill(lastWeek);
  await col.getByLabel('Amount (K)').fill('91');
  await col.getByLabel('Counted by').fill('Ruth Annan');
  await col.getByLabel('Verified by').fill('Pat Admin');
  await press(col.getByRole('button', { name: 'Save collection' }));
  await expect(col.getByRole('button', { name: '✓ Approve theirs' })).toBeInViewport({ ratio: 1 });
  await expect(col.getByTestId('service-hint')).toHaveCount(0);
  await expect(col.getByTestId('double')).toContainText('recorded by another Treasurer');
  if (shots) await pat.screenshot({ path: `${shots}/double.png`, scale: 'css' });
  await col.getByRole('button', { name: '✓ Approve theirs' }).click();
  await expect(col).toHaveCount(0);
  await expect(pat.getByTestId('waiting-elsewhere')).toHaveCount(0);
  const kept = (await readAll('contributions')).filter((d) => d.data.date === lastWeek).map((d) => d.data);
  expect(
    kept.map((d) => `${d.amount} ${d.status} ${d.reviewedAs ?? ''} ${d.reviewedName ?? ''}`.trim()).sort(),
  ).toEqual([
    '174 approved elder Eli Elder',
    '174 rejected  Eli Elder',
    '88 approved witness Ruth Annan',
    '91 approved treasurer Pat Admin',
  ]);
});
