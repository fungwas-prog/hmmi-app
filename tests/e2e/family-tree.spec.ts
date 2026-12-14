import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';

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
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'People' }).click();
  await page.getByRole('tab', { name: /Families/ }).click();
  await page.getByTestId('family-row').filter({ hasText: 'Banda family' }).click();
  const fam = page.getByRole('dialog', { name: 'Banda family' });
  await fam.getByRole('button', { name: '🌳 Fill in the family tree from these roles' }).click();
  await expect(fam.getByRole('status')).toContainText('Linked: 3 people');

  // John's tree: his parents; then add Peter's late father, who was not a member.
  await fam.getByRole('button', { name: 'Family tree of John Banda' }).click();
  const tree = page.getByTestId('family-tree');
  await expect(tree.getByRole('group', { name: 'Parents' })).toContainText('Peter Banda');
  await expect(tree.getByRole('group', { name: 'Parents' })).toContainText('Grace Banda');
  await tree.getByRole('group', { name: 'Parents' }).getByRole('button', { name: 'Peter Banda', exact: true }).click();
  await expect(tree.getByRole('group', { name: 'Peter Banda and spouse' })).toContainText('Grace Banda');
  await expect(tree.getByRole('group', { name: 'Children' })).toContainText('John Banda');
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
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Check-In' }).click();
  // Five on the roll (Pat, Uma, Peter, Grace, John): Moses is not counted.
  await expect(page.getByRole('region', { name: 'Check-In' })).toContainText(/\b5\s*members/);
});
