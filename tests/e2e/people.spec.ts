import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

test.beforeAll(async () => {
  await seedPeople({
    'p-admin': 'Pat Admin',
    'p-usher': 'Uma Usher',
    'p-tr': 'Tina Treasurer',
    p1: 'Joseph Mwale',
    p2: 'Ruth Mwale',
    p3: 'Daniel Mwale',
    'p-kal': 'Kalenga',
    'p-mk': 'Martha Kalenga',
    'p-bana': 'Bana Ruth',
  });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
  await grant('pat@example.com', 'tina@example.com', 'p-tr', ['treasurer']);
});

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

test('an usher edits a person and maps a family', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await nav(page).getByRole('button', { name: 'People' }).click();

  // Edit Joseph: phone on the roll, email and baptism in personal details.
  await page.getByTestId('person-row').filter({ hasText: 'Joseph Mwale' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Phone').fill('+260977000111');
  await d.getByLabel('Email').fill('joseph@example.com');
  await d.getByRole('radiogroup', { name: 'Baptized?' }).getByText('Yes', { exact: true }).click();
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('Saved 3 changes for Joseph Mwale');

  // Create the Mwale family and add the three of them with roles.
  await page.getByRole('tab', { name: /Families/ }).click();
  await page.getByPlaceholder('New family, e.g. Mwale family').fill('Mwale family');
  await page.getByRole('button', { name: 'Create' }).click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading', { name: 'Mwale family' })).toBeVisible();
  for (const name of ['Joseph Mwale', 'Ruth Mwale', 'Daniel Mwale']) {
    await f.getByPlaceholder('Type a name…').fill(name);
    await f.getByRole('button', { name: `Add ${name} to this family` }).click();
  }
  await expect(f.getByRole('group', { name: 'Members (3)' })).toBeVisible();
  await f.getByLabel('Role of Ruth Mwale').selectOption('spouse');
  await f.getByLabel('Role of Daniel Mwale').selectOption('child');
  await f.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('family-row').filter({ hasText: 'Mwale family' })).toContainText(
    'Joseph, Ruth, Daniel',
  );

  await expect(page.getByRole('button', { name: 'Changes on this phone' })).not.toContainText(/\d/, {
    timeout: 15_000,
  });

  const people = Object.fromEntries((await readAll('people')).map((p) => [p.id, p.data]));
  const fam = (await readAll('families')).find((x) => x.data.name === 'Mwale family')!;
  expect(people.p1).toMatchObject({ phone: '+260977000111', familyId: fam.id, familyRole: 'head' });
  expect(people.p2).toMatchObject({ familyId: fam.id, familyRole: 'spouse' });
  expect(people.p3).toMatchObject({ familyId: fam.id, familyRole: 'child' });
  const [profile] = await readAll('people/p1/private');
  expect(profile.data).toMatchObject({ email: 'joseph@example.com', baptized: 'yes' });
  const history = (await readAll('people/p1/history')).map((h) => h.data.field).sort();
  expect(history).toEqual(['baptized', 'email', 'familyId', 'familyRole', 'phone']);
});

test('an Elder sees who changed what', async ({ page }) => {
  await signIn(page, 'pat@example.com');
  await nav(page).getByRole('button', { name: 'People' }).click();
  await page.getByTestId('person-row').filter({ hasText: 'Joseph Mwale' }).click();
  await page.getByRole('dialog').getByText('History').click();
  await expect(page.getByRole('dialog').getByText('Phone: — → +260977000111')).toBeVisible();
});

test('the Treasury has no People tab', async ({ page }) => {
  await signIn(page, 'tina@example.com');
  await expect(nav(page).getByRole('button', { name: 'Finance' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'People' })).toHaveCount(0);
});

test('an Admin gives access before someone first signs in, and it applies when they do', async ({ page, browser }) => {
  await signIn(page, 'pat@example.com');
  await nav(page).getByRole('button', { name: 'People' }).click();
  await page.getByTestId('person-row').filter({ hasText: 'Daniel Mwale' }).click();
  const d = page.getByRole('dialog');
  // Who it is, at the top of the page.
  await expect(d.getByTestId('person-head')).toContainText('Daniel Mwale');
  await expect(d.getByTestId('person-head')).toContainText('Member');
  // …and what the rest of the app knows of them.
  await expect(d.getByTestId('person-about')).toContainText('Attendance');
  // Closed at first, showing the state; tap to open.
  await expect(d.getByTestId('access-state')).toHaveText('No app access yet');
  await expect(d.getByLabel('Google email')).toHaveCount(0);
  await d.getByRole('button', { name: /App access/ }).click();
  await d.getByLabel('Google email').fill('daniel@example.com');
  await d.getByLabel('Usher').check();
  await d.getByRole('button', { name: 'Give app access' }).click();
  await expect(d.getByRole('status')).toContainText('It applies when they first sign in with daniel@example.com');
  await expect(d.getByTestId('access-state')).toHaveText('Ready: applies when daniel@example.com first signs in');

  // Daniel signs in for the first time, on his own phone.
  const phone = await browser.newContext();
  const his = await phone.newPage();
  await signIn(his, 'daniel@example.com').catch(() => {});
  await expect(his.getByTestId('roles')).toHaveText('Member, Usher', { timeout: 20_000 });
  await phone.close();

  await page.reload();
  await nav(page).getByRole('button', { name: 'People' }).click();
  await page.getByTestId('person-row').filter({ hasText: 'Daniel Mwale' }).click();
  await expect(page.getByRole('dialog').getByTestId('access-state')).toHaveText('✓ Signs in as daniel@example.com');
});

test('names to check: an usher sees forms of respect and single names, with who they might be', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await nav(page).getByRole('button', { name: 'People' }).click();
  await page.getByRole('button', { name: /Names to check \(2\)/ }).click();
  const list = page.getByRole('dialog', { name: 'Names to check (2)' });
  const kal = list.getByTestId('name-check').filter({ hasText: 'Kalenga' }).first();
  await expect(kal).toContainText('Only one name');
  await expect(kal.getByRole('button', { name: 'Martha Kalenga', exact: true })).toBeVisible();
  await expect(list.getByTestId('name-check').filter({ hasText: 'Bana Ruth' })).toContainText('The mother of Ruth');
  // Opening one lets the usher give the full name.
  await kal.getByRole('button', { name: 'Kalenga', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Full name')).toHaveValue('Kalenga');
  await page.keyboard.press('Escape');

  // The usher, who keeps the register, merges the two records into one.
  await page.getByRole('button', { name: /Names to check/ }).click();
  await page
    .getByRole('dialog', { name: /Names to check/ })
    .getByRole('button', { name: 'Same person: Kalenga and Martha Kalenga' })
    .click();
  const m = page.getByRole('dialog', { name: /Possible duplicates/ });
  await m.getByRole('button', { name: 'Merge…' }).click();
  await m.getByRole('button', { name: 'Merge into Martha Kalenga' }).click();
  await expect(m.getByRole('status')).toContainText('Kalenga merged into Martha Kalenga');
  await expect.poll(async () => (await readAll('people')).find((x) => x.id === 'p-kal')?.data.mergedInto).toBe('p-mk');
});
