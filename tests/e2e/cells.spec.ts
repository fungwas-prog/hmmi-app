import { expect, test, type Page } from '@playwright/test';
import { grant, makeAdmin, openTab, readAll, seedPeople } from './helpers';

// Cell meetings: an Elder sets a cell up and places people in it; its moderator keeps the
// host homes and takes attendance; a member sees where it meets; nobody else sees it.
test.beforeAll(async () => {
  await seedPeople(
    { 'p-admin': 'Pat Admin', 'p-mo': 'Mo Banda', 'p-out': 'Olu Outside' },
    {
      'families/f-z': { name: 'Zulu family' },
      'people/p-za': { name: 'Zak Zulu', kind: 'member', status: 'active', familyId: 'f-z', phone: null },
      'people/p-zb': { name: 'Zoe Zulu', kind: 'member', status: 'active', familyId: 'f-z', phone: null },
    },
  );
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'mo@example.com', 'p-mo', ['member']);
  await grant('pat@example.com', 'zak@example.com', 'p-za', ['member']);
  await grant('pat@example.com', 'olu@example.com', 'p-out', ['member']);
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
const cells = async () => (await readAll('cells')).map((c) => c.data);

test('an Elder sets up a cell; its moderator takes attendance; a member sees where it meets', async ({
  page,
  browser,
}, info) => {
  // The Elder: a new cell, its moderator, a family placed in it.
  await signIn(page, 'pat@example.com');
  await openTab(page, 'Cells');
  await expect(page.getByTestId('cells')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('empty')).toContainText('No cells yet');
  await page.getByRole('button', { name: '+ New cell' }).click();
  const form = page.getByTestId('cell-form');
  await form.getByLabel('Name').fill('Kyawama cell');
  await form.getByLabel('Area it covers').fill('Kyawama');
  await form.getByLabel('Day it meets').selectOption({ label: 'Thursday' });
  await form.locator('#cell-mod').fill('Mo Banda');
  await form.locator('#cell-mod').press('Enter');
  await form.getByRole('button', { name: 'Save cell' }).click();
  const card = page.getByTestId('cell').filter({ hasText: 'Kyawama cell' });
  await expect(card).toContainText('Meets on Thursdays at 18:00');
  await expect(card).toContainText('Led by Mo Banda (moderator)');
  await card.getByRole('button', { name: /^Members/ }).click();
  const people = page.getByTestId('cell-people');
  await people.getByLabel('A family to add').selectOption({ label: 'Zulu family' });
  await people.getByRole('button', { name: 'Add family' }).click();
  await expect(people).toContainText('Zak Zulu');
  await expect
    .poll(async () => ((await cells())[0]?.memberIds as string[] | undefined)?.slice().sort(), { timeout: 20_000 })
    .toEqual(['p-mo', 'p-za', 'p-zb']);

  // The moderator (a plain member): the host homes in turn, then the meeting.
  const mo = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(mo, 'mo@example.com');
  await openTab(mo, 'Cells');
  const mine = mo.getByTestId('cell');
  await expect(mine).toContainText('Kyawama cell');
  await mine.getByRole('button', { name: /^Host homes/ }).click();
  const homes = mo.getByTestId('cell-hosts-page');
  for (const h of ['The Zulu home', 'The Banda home']) {
    await homes.getByLabel('A home to add').fill(h);
    await homes.getByRole('button', { name: 'Add home' }).click();
    await expect(homes.getByRole('listitem').filter({ hasText: h })).toBeVisible();
  }
  await mo.getByRole('button', { name: '← Back to Kyawama cell' }).click();
  // With no meeting yet, the first home is offered for the next one.
  await expect(mine.getByTestId('cell-next')).toContainText('at the Zulu home');
  await mine.getByRole('button', { name: 'Take attendance' }).click();
  const meet = mo.getByTestId('cell-meeting');
  await expect(meet.getByTestId('cell-count')).toContainText('0 of 3 came');
  await meet.getByRole('button', { name: 'Mo Banda' }).click();
  await meet.getByRole('button', { name: 'Zoe Zulu' }).click();
  await meet.getByLabel('A visitor’s name').fill('A Neighbour');
  await meet.getByRole('button', { name: 'Add visitor' }).click();
  await meet.getByLabel(/^Prayer requests/).fill('For the Zulu family');
  await meet.getByLabel(/^Prayer requests/).blur();
  await expect(meet.getByTestId('cell-count')).toContainText('2 of 3 came · 1 visitor');
  await meet.getByRole('button', { name: 'Send the week’s report' }).click();
  await expect(meet.getByTestId('cell-count')).toContainText('report sent');
  const id = (await readAll('cells'))[0]!.id;
  await expect
    .poll(async () => (await readAll(`cells/${id}/meetings`))[0]?.data, { timeout: 20_000 })
    .toMatchObject({
      host: 'The Zulu home',
      visitors: ['A Neighbour'],
      prayer: 'For the Zulu family',
      reported: true,
    });
  expect(((await readAll(`cells/${id}/meetings`))[0]!.data.present as string[]).sort()).toEqual(['p-mo', 'p-zb']);

  // A member of the cell sees when and where; nothing to change, and not who came.
  const zak = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(zak, 'zak@example.com');
  await openTab(zak, 'Cells');
  await expect(zak.getByTestId('cell')).toContainText('Kyawama cell');
  await expect(zak.getByTestId('cell-next')).toContainText('Next meeting');
  await expect(zak.getByRole('button', { name: 'Take attendance' })).toHaveCount(0);
  await expect(zak.getByText('Past meetings')).toHaveCount(0);

  // Someone in no cell sees none.
  const olu = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(olu, 'olu@example.com');
  await openTab(olu, 'Cells');
  await expect(olu.getByTestId('empty')).toContainText('You are not in a cell yet');
});

test('the Elders post the week’s lesson; moderators get their notes and the week ahead; members this week’s only', async ({
  page,
  browser,
}, info) => {
  await signIn(page, 'pat@example.com');
  await openTab(page, 'Cells');
  await expect(page.getByTestId('cells')).toHaveAttribute('data-ready', 'true');
  // The Elders' week: the cell that met has reported, with its prayer request.
  const week = page.getByTestId('cells-week');
  await expect(week).toContainText('1 of 1 cells have sent their report');
  await expect(week).toContainText('Prayer: For the Zulu family');

  const post = async (title: string) => {
    await page.getByTestId('cell-lesson').getByRole('button', { name: '+ Post a lesson' }).click();
    const f = page.getByTestId('lesson-form');
    await f.getByLabel('Title').fill(title);
    await f.getByLabel('Scripture readings').fill('John 15:1-11');
    await f.getByLabel('The study').fill('Read the passage together, slowly.');
    await f.getByLabel(/^Questions to talk over/).fill('What does it mean to abide?');
    await f.getByLabel(/^Notes for the moderators/).fill('Open with a song.');
    await f.getByRole('button', { name: 'Post lesson' }).click();
  };
  // The first is for this week; the next one posted is for the week after.
  await post('Abiding in the vine');
  await expect(page.getByTestId('cell-lesson')).toContainText('Abiding in the vine');
  await post('Sabbath rest');
  await expect(page.getByTestId('cell-lesson')).toContainText('Sabbath rest');
  await expect.poll(async () => (await readAll('cellLessons')).length, { timeout: 20_000 }).toBe(2);

  // The moderator: this week's with the notes for moderators, and next week's to prepare.
  const mo = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(mo, 'mo@example.com');
  await openTab(mo, 'Cells');
  const lesson = mo.getByTestId('cell-lesson');
  await expect(lesson).toContainText('Abiding in the vine');
  await expect(lesson).toContainText('Sabbath rest');
  await lesson.getByRole('button', { name: 'Open the study' }).click();
  const study = mo.getByRole('dialog');
  await expect(study).toContainText('Read the passage together, slowly.');
  await expect(study).toContainText('Open with a song.');

  // A member: this week's study, without the moderators' notes, and not the week ahead.
  const zak = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await signIn(zak, 'zak@example.com');
  await openTab(zak, 'Cells');
  const his = zak.getByTestId('cell-lesson');
  await expect(his).toContainText('Abiding in the vine');
  await expect(his).not.toContainText('Sabbath rest');
  await his.getByRole('button', { name: 'Open the study' }).click();
  await expect(zak.getByRole('dialog')).toContainText('Read the passage together, slowly.');
  await expect(zak.getByRole('dialog')).not.toContainText('Open with a song.');
});
