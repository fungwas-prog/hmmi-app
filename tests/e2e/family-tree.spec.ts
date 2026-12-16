import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople, openTab } from './helpers';

test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-usher': 'Uma Usher', t1: 'Peter Banda', t2: 'Grace Banda', t3: 'John Banda' },
    { 'families/fb': { name: 'Banda family' } },
  );
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const { doc, updateDoc } = await import('firebase/firestore');
  const env = await initializeTestEnvironment({ projectId: 'demo-hmmi', firestore: { host: '127.0.0.1', port: 8080 } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [id, role, gender] of [
      ['t1', 'head', 'Male'],
      ['t2', 'spouse', 'Female'],
      ['t3', 'child', 'Male'],
    ])
      await updateDoc(doc(ctx.firestore(), `people/${id}`), { familyId: 'fb', familyRole: role, gender });
  });
  await env.cleanup();
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'uma@example.com', 'p-usher', ['usher']);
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

test('an usher builds a family tree from household roles and adds a grandparent', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await openTab(page, 'People');
  await page.getByRole('tab', { name: /Families/ }).click();
  await page.getByTestId('family-row').filter({ hasText: 'Banda family' }).click();
  const fam = page.getByRole('dialog', { name: 'Banda family' });
  await fam.getByRole('button', { name: 'Fill in the family tree from these roles' }).click();
  await expect(fam.getByRole('status')).toContainText('Linked: 3 people');

  // John's tree: his parents; then add Peter's late father, who was not a member.
  await fam.getByRole('button', { name: 'Family tree of John Banda' }).click();
  const tree = page.getByTestId('family-tree');
  await expect(tree.getByRole('group', { name: 'Parents' })).toContainText('Peter Banda');
  await expect(tree.getByRole('group', { name: 'Parents' })).toContainText('Grace Banda');
  await tree.getByRole('group', { name: 'Parents' }).getByRole('button', { name: 'Peter Banda', exact: true }).click();
  await expect(tree.getByRole('group', { name: 'Peter Banda and spouse' })).toContainText('Grace Banda');
  await expect(tree.getByRole('group', { name: 'Sons and daughters' })).toContainText('John Banda');
  await tree.getByRole('button', { name: '+ Father' }).click();
  const add = page.getByRole('dialog', { name: 'Father of Peter Banda' });
  await add.getByLabel('Full name').fill('Moses Banda');
  await add.getByRole('button', { name: 'Add Moses Banda' }).click();
  await expect(tree.getByRole('group', { name: 'Parents' })).toContainText('Moses Banda');
  await tree.getByRole('button', { name: '‹ Back to John Banda' }).click();
  await expect(tree.getByRole('group', { name: 'Grandparents' })).toContainText('Moses Banda');

  const moses = (await readAll('people')).find((p) => p.data.name === 'Moses Banda')!;
  expect(moses.data).toMatchObject({ status: 'relative', gender: 'Male' });

  // A relative who is not a member stays off Check-In.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await openTab(page, 'Check-In');
  // Five on the roll (Pat, Uma, Peter, Grace, John): Moses is not counted.
  await expect(page.getByRole('region', { name: 'Check-In' })).toContainText(/\b5\s*members/);
});

test('when a son marries, the couple can start their own family; his parents stay linked', async ({ page }) => {
  await signIn(page, 'uma@example.com');
  await openTab(page, 'People');
  await page.getByRole('tab', { name: /Families/ }).click();
  await page.getByTestId('family-row').filter({ hasText: 'Banda family' }).click();
  await page
    .getByRole('dialog', { name: 'Banda family' })
    .getByRole('button', { name: 'Family tree of John Banda' })
    .click();
  const tree = page.getByTestId('family-tree');
  await tree.getByRole('button', { name: '+ Husband or wife' }).click();
  const add = page.getByRole('dialog', { name: 'Husband or wife of John Banda' });
  await add.getByLabel('Full name').fill('Mary Phiri');
  await add.getByLabel('Gender').selectOption('Female');
  await add.getByLabel('A member of the church (on Check-In)').check();
  await add.getByRole('button', { name: 'Add Mary Phiri' }).click();

  // Where will they live? A new family of their own, named after him (his parents' name is taken).
  const home = page.getByRole('dialog', { name: 'Where will John Banda and Mary Phiri live?' });
  await expect(home.getByLabel('A new family of their own')).toBeChecked();
  await expect(home.getByLabel('Name')).toHaveValue('John Banda family');
  await expect(home.getByLabel('Head of the family')).toHaveValue(/.+/);
  await home.getByRole('button', { name: 'Save' }).click();
  await expect(home).toHaveCount(0);

  // Saved in the background: wait for both.
  const both = async () => {
    const people = await readAll('people');
    return [
      people.find((p) => p.data.name === 'John Banda')!.data,
      people.find((p) => p.data.name === 'Mary Phiri')!.data,
    ];
  };
  await expect.poll(async () => (await both())[1]!.familyRole, { timeout: 10_000 }).toBe('spouse');
  const [john, mary] = (await both()) as [Record<string, unknown>, Record<string, unknown>];
  expect(john).toMatchObject({ familyRole: 'head', fatherId: 't1', motherId: 't2' });
  expect(mary).toMatchObject({ familyRole: 'spouse', familyId: john.familyId });
  expect(john.familyId).not.toBe('fb');

  // On his father's tree: John with Mary, and the family they now live in. (Peter, still in
  // the Banda family, now shows it under his name on John's tree.)
  await tree
    .getByRole('group', { name: 'Parents' })
    .getByRole('button', { name: /^Peter Banda/ })
    .click();
  const sons = tree.getByRole('group', { name: 'Sons and daughters' });
  await expect(sons).toContainText('John Banda');
  await expect(sons).toContainText('Mary Phiri');
  await expect(sons).toContainText('John Banda family');
});
