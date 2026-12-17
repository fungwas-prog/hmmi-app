import { expect, test, type Browser, type Page } from '@playwright/test';
import { grant, makeAdmin, readAll, seedPeople } from './helpers';
import { churchDate } from '../../shared/attendance';

test.beforeAll(async () => {
  await seedPeople({ 'p-admin': 'Pat Admin', 'p-una': 'Una Usher', 'p-sam': 'Sam Sparky', 'p-zed': 'Zed Member' });
  await makeAdmin('pat@example.com', 'p-admin');
  await grant('pat@example.com', 'una@example.com', 'p-una', ['usher']);
  await grant('pat@example.com', 'sam@example.com', 'p-sam', ['member']);
  await grant('pat@example.com', 'zed@example.com', 'p-zed', ['member']);
});

async function as(browser: Browser, baseURL: string | undefined, email: string): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await page.goto('/');
  await page.waitForFunction(() => '__hmmiTestSignIn' in window);
  await page.evaluate(
    (e) => (window as unknown as { __hmmiTestSignIn(e: string): Promise<void> }).__hmmiTestSignIn(e),
    email,
  );
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return page;
}

async function openPlanner(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.getByRole('button', { name: 'Planner' }).count())
    return nav.getByRole('button', { name: 'Planner' }).click();
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Planner' }).click();
}
async function pick(scope: ReturnType<Page['getByRole']>, group: string, name: string) {
  await scope.getByRole('group', { name: group }).getByRole('searchbox').fill(name.slice(0, 4));
  await scope.getByRole('button', { name: `+ ${name}` }).click();
}

test('a plan’s team works on it by role; the church sees what is open to it', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const base = info.project.use.baseURL;

  // An Elder starts the crossover plan with Una as Project lead.
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await expect(dlg.getByLabel('Event')).toHaveValue('Crossover Night Service');
  await dlg.getByLabel('Where').fill('Main church');
  await pick(dlg, 'Project lead (can add the rest of the team)', 'Una Usher');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Crossover Night Service' })).toBeVisible();
  await expect(pat.getByTestId('programme-item')).toHaveCount(9);
  await expect(pat.getByTestId('task')).toHaveCount(8);

  // The programme: reorder, and an item led by Una and the Elders.
  await pat.getByRole('button', { name: 'Move Countdown up' }).click();
  await expect(pat.getByTestId('programme-item').nth(5)).toContainText('Countdown');
  await pat.getByRole('button', { name: '+ Programme item' }).click();
  const item = pat.getByRole('dialog', { name: 'New programme item' });
  await item.getByLabel('Item').fill('Holy Communion');
  await pick(item, 'Who leads it', 'Una Usher');
  await item.getByRole('group', { name: 'Who leads it' }).getByRole('searchbox').fill('The Elders');
  await item.getByRole('button', { name: '+ “The Elders” (not in the app)' }).click();
  await item.getByRole('button', { name: 'Save' }).click();
  await expect(pat.getByTestId('programme-item').last()).toContainText('Holy Communion · Una Usher, The Elders');

  // Sam gets the generator, and the fuel to buy; the Elder approves the fuel.
  // On a phone the plan shows one part at a time: Programme, Tasks or Budget.
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  const gen = pat.getByTestId('task').filter({ hasText: 'Generator' });
  await gen.getByRole('button', { name: /^Edit Generator/ }).click();
  const tdlg = pat.getByRole('dialog', { name: 'Task' });
  await pick(tdlg, 'Resources (who)', 'Sam Sparky');
  await tdlg.getByRole('button', { name: 'Save' }).click();
  await expect(gen).toContainText('Sam Sparky');
  await pat.getByRole('tab', { name: 'Budget' }).click();
  const fuel = pat.getByTestId('budget-line').filter({ hasText: 'Fuel for the generator' });
  await fuel.getByRole('button', { name: 'Edit Fuel for the generator' }).click();
  const ldlg = pat.getByRole('dialog', { name: 'Budget line' });
  await ldlg.getByLabel('Estimate (K)').fill('600');
  await pick(ldlg, 'Who buys it', 'Sam Sparky');
  await ldlg.getByRole('button', { name: 'Save' }).click();
  await expect(fuel).toContainText('Waiting for approval');
  // No approval before a quote for the price.
  await expect(fuel.getByRole('button', { name: '✓ Approve' })).toHaveCount(0);
  await expect(fuel).toContainText('Needs a price and a quote before approval');
  await fuel.getByRole('button', { name: 'Edit Fuel for the generator' }).click();
  await ldlg.getByLabel(/Quote/).fill('Puma Solwezi, 16 Dec');
  await ldlg.getByRole('button', { name: 'Save' }).click();
  await expect(fuel.getByTestId('quote')).toHaveText('Quote: Puma Solwezi, 16 Dec');
  await fuel.getByRole('button', { name: '✓ Approve' }).click();
  await expect(fuel).toContainText('Approved · Pat Admin');

  // Publish the programme sheet (logo, church name) to Home's calendar.
  await pat.getByRole('button', { name: 'Programme sheet' }).click();
  const sheet = pat.getByTestId('programme-sheet');
  await expect(sheet.getByRole('img', { name: 'HMMI logo' })).toBeVisible();
  await expect(sheet).toContainText("Heavenly Messengers Ministries Int'l");
  await pat.getByLabel('Theme line (optional)').fill('Crossing over with God');
  await pat.getByRole('button', { name: 'Publish to everyone' }).click();
  await expect(pat.getByRole('status').filter({ hasText: 'Published' })).toBeVisible();

  // Una, the lead: adds Sam as Electrician and opens the plan to the church (budget kept to the team).
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(una.getByText('You are on the team: Project lead')).toBeVisible();
  await una.getByRole('button', { name: /^Team/ }).click();
  const team = una.getByRole('dialog', { name: /Team/ });
  await pick(team, 'People', 'Sam Sparky');
  await team.getByLabel('Role', { exact: true }).selectOption('Electrician');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await team.getByLabel('The whole church').check();
  await team.getByRole('button', { name: 'Save team' }).click();
  await expect(team.getByRole('status')).toHaveText('Saved.');
  await expect(team.getByTestId('team-member')).toHaveCount(2);
  await una.keyboard.press('Escape');

  // Reminders: Sam has a task and something to buy.
  await una.getByRole('button', { name: 'Send reminders' }).click();
  const rem = una.getByRole('dialog', { name: 'Send reminders' });
  await expect(rem.getByTestId('reminder').filter({ hasText: 'Sam Sparky' })).toContainText('1 task · 1 to buy');
  await rem.getByRole('button', { name: /Remind all/ }).click();
  await expect(rem.getByRole('status')).toContainText('people with something to do');
  await una.keyboard.press('Escape');

  // Sam, the electrician: ticks off his task and records the fuel bought; nothing else to change.
  const sam = await as(browser, base, 'sam@example.com');
  await openPlanner(sam);
  await sam.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(sam.getByText('You are on the team: Electrician')).toBeVisible();
  await expect(sam.getByRole('button', { name: '+ Task' })).toHaveCount(0);
  await expect(sam.getByRole('button', { name: '+ Programme item' })).toHaveCount(0);
  await sam.getByRole('tab', { name: 'Tasks' }).click();
  await expect(sam.getByTestId('task').filter({ hasText: 'Decorations' }).getByRole('checkbox')).toBeDisabled();
  await sam.getByTestId('task').filter({ hasText: 'Generator' }).getByRole('checkbox').check();
  await expect(sam.getByRole('heading', { name: 'Tasks (1/8)' })).toBeVisible();
  await sam.getByRole('tab', { name: 'Budget' }).click();
  const sfuel = sam.getByTestId('budget-line').filter({ hasText: 'Fuel for the generator' });
  await sfuel.getByRole('button', { name: 'Bought' }).click();
  await sam
    .getByRole('dialog', { name: /Bought/ })
    .getByLabel('What it cost (K)')
    .fill('580');
  const bought = sam.getByRole('dialog', { name: /Bought/ });
  await bought.getByRole('combobox', { name: 'What it is' }).selectOption('Photo of what was bought');
  await bought.getByLabel('Photo or PDF').setInputFiles({
    name: 'fuel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(bought.getByTestId('attachment')).toContainText('Photo of what was bought');
  await sam
    .getByRole('dialog', { name: /Bought/ })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(sfuel).toContainText('spent K 580.00');
  await expect.poll(async () => (await readAll('plans')).length).toBe(1);

  // Zed, in the church but not on the team: the programme, not the budget or the tasks.
  const zed = await as(browser, base, 'zed@example.com');
  await openPlanner(zed);
  await zed.getByTestId('plan').filter({ hasText: 'Crossover Night Service' }).click();
  await expect(zed.getByTestId('programme-item')).toHaveCount(10);
  await expect(zed.getByTestId('run-sheet')).toHaveCount(0);
  await expect(zed.getByTestId('programme-item').last()).toContainText('Holy Communion · Una Usher, The Elders');
  await expect(zed.getByText('For the team.')).toHaveCount(2);
  await expect(zed.getByRole('button', { name: '+ Programme item' })).toHaveCount(0);
  await zed.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Home' }).click();
  await zed.getByRole('button', { name: 'Programme' }).click();
  await expect(zed.getByTestId('programme-sheet')).toContainText('Crossing over with God');
});

test('a funded project from its template; filters; a copy of a plan; removing works with no signal', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  let dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Funded project' });
  await dlg.getByLabel('Project', { exact: true }).fill('Church roof');
  await dlg.getByLabel('Target date').fill('2027-06-30');
  await dlg.getByRole('combobox', { name: /^Fund\b/ }).selectOption('Building Fund');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church roof' })).toBeVisible();
  await expect(pat.getByText('Project · Building Fund')).toBeVisible();
  await expect(pat.getByTestId('task')).toHaveCount(4);
  await expect(pat.getByTestId('budget-line')).toHaveCount(3);

  // Removing a budget line with no signal: gone once the signal returns.
  await pat.getByRole('tab', { name: 'Budget' }).click();
  await pat.context().setOffline(true);
  const transport = pat.getByTestId('budget-line').filter({ hasText: 'Transport and delivery' });
  await transport.getByRole('button', { name: /Remove/ }).click();
  await transport.getByRole('button', { name: /Remove/ }).click();
  await expect(pat.getByTestId('budget-line')).toHaveCount(2);
  await pat.context().setOffline(false);
  await expect
    .poll(
      async () => {
        // The plan may still be on its way from this phone's outbox.
        const plan = (await readAll('plans')).find((p) => p.data.title === 'Church roof');
        return plan ? (await readAll(`plans/${plan.id}/budget`)).length : -1;
      },
      { timeout: 30_000 },
    )
    .toBe(2);

  // The list: projects and events apart.
  await pat.getByRole('button', { name: '‹ All plans' }).click();
  await pat.getByRole('button', { name: 'Projects' }).click();
  await expect(pat.getByTestId('plan')).toHaveText([/Church roof/]);
  await pat.getByRole('button', { name: 'Events' }).click();
  await expect(pat.getByTestId('plan').filter({ hasText: 'Church roof' })).toHaveCount(0);
  await pat.getByRole('button', { name: 'All', exact: true }).click();

  // A copy of the project: its tasks and budget come along.
  await pat.getByRole('button', { name: '+ New plan' }).click();
  dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Church roof (2027)' });
  await expect(dlg.getByLabel('Project', { exact: true })).toHaveValue('Church roof');
  await dlg.getByLabel('Project', { exact: true }).fill('Church roof, phase 2');
  await dlg.getByLabel('Target date').fill('2027-12-31');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church roof, phase 2' })).toBeVisible();
  await expect(pat.getByTestId('task')).toHaveCount(4);
  await expect(pat.getByTestId('budget-line')).toHaveCount(2);
});

test('the overnight programme: moderators confirm who is ready, then tick it off as it runs', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const base = info.project.use.baseURL;
  const today = churchDate(Date.now());

  // An Elder starts it from the template, with Una as Project lead.
  const pat = await as(browser, base, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Overnight prayer' });
  await expect(dlg.getByLabel('Event')).toHaveValue('Overnight Prayer Programme');
  await dlg.getByLabel('Date').fill(today);
  await pick(dlg, 'Project lead (can add the rest of the team)', 'Una Usher');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Overnight Prayer Programme' })).toBeVisible();
  await expect(pat.getByTestId('programme-item')).toHaveCount(8);
  await expect(pat.getByTestId('budget-line')).toHaveCount(10);
  // Offered in Check-In on its night.
  await expect
    .poll(async () =>
      (await readAll('activities'))
        .filter((a) => a.data.planId)
        .map((a) => [a.data.name, a.data.date, a.data.startTime, a.data.endTime]),
    )
    .toContainEqual(['Overnight Prayer Programme', today, '19:00', '05:00']);

  // Una makes Sam a moderator.
  const una = await as(browser, base, 'una@example.com');
  await openPlanner(una);
  await una.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await una.getByRole('button', { name: /^Team/ }).click();
  const team = una.getByRole('dialog', { name: /Team/ });
  await pick(team, 'People', 'Sam Sparky');
  await team.getByLabel('Role', { exact: true }).selectOption('Moderator');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await pick(team, 'People', 'Zed Member');
  await team.getByLabel('Role', { exact: true }).selectOption('Budget contributor');
  await team.getByRole('button', { name: '+ Add 1' }).click();
  await team.getByRole('button', { name: 'Save team' }).click();
  await expect(team.getByRole('status')).toHaveText('Saved.');

  // Zed keeps only his own lines: adds and prices one; the others are not his to change.
  const zed = await as(browser, base, 'zed@example.com');
  await openPlanner(zed);
  await zed.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await zed.getByRole('tab', { name: 'Budget' }).click();
  await expect(zed.getByRole('button', { name: 'Edit Speakers ×2' })).toHaveCount(0);
  await expect(zed.getByRole('button', { name: /Ask Treasury|Approve/ })).toHaveCount(0);
  await zed.getByRole('button', { name: '+ Budget line' }).click();
  const zl = zed.getByRole('dialog', { name: 'New budget line' });
  await zl.getByLabel('For', { exact: true }).fill('Rope and bucket');
  await zl.getByLabel('Estimate (K)').fill('150');
  await zl.getByRole('button', { name: 'Save' }).click();
  const rope = zed.getByTestId('budget-line').filter({ hasText: 'Rope and bucket' });
  await expect(rope).toContainText('Waiting for approval');
  await expect(rope).toContainText('Zed Member');
  await expect(rope.getByRole('button', { name: 'Edit Rope and bucket' })).toBeVisible();
  await expect(zed.getByRole('button', { name: 'Changes on this phone' }).getByRole('img')).toHaveAccessibleName(
    'Up to date',
    { timeout: 15_000 },
  );

  // Before the night: Sam follows up and marks who is ready.
  const sam = await as(browser, base, 'sam@example.com');
  await openPlanner(sam);
  await sam.getByTestId('plan').filter({ hasText: 'Overnight Prayer Programme' }).click();
  await expect(sam.getByText('You are on the team: Moderator')).toBeVisible();
  const sheet = sam.getByTestId('run-sheet');
  await expect(sheet).toHaveText('0 of 8 confirmed ready · 0 done');
  const inter = sam.getByTestId('programme-item').filter({ hasText: 'Intercession' });
  await inter.getByRole('button', { name: 'Not confirmed' }).click();
  await expect(inter.getByRole('button', { name: '✓ Ready' })).toBeVisible();
  await expect(sheet).toHaveText('1 of 8 confirmed ready · 0 done');

  // On the night: ticked off as it happens, a note, and an item added as it happens.
  const start = sam.getByTestId('programme-item').filter({ hasText: 'Start: opening prayer' });
  await start.getByRole('checkbox', { name: /done/ }).check();
  await expect(start).toContainText(/Done \d\d:\d\d/);
  await expect(sheet).toHaveText('2 of 8 confirmed ready · 1 done');
  await inter.getByRole('button', { name: 'Edit Intercession' }).click();
  const ed = sam.getByRole('dialog', { name: 'Programme item' });
  await ed.getByLabel('Notes').fill('Martin stood in for Mike');
  await ed.getByRole('button', { name: 'Save' }).click();
  await expect(inter).toContainText('Martin stood in for Mike');
  await expect(inter.getByRole('button', { name: '✓ Ready' })).toBeVisible();
  await sam.getByRole('button', { name: '+ Programme item' }).click();
  const add = sam.getByRole('dialog', { name: 'New programme item' });
  await expect(add.getByLabel('Time')).toHaveValue(/\d\d:\d\d/);
  await add.getByLabel('Item').fill('Special song by the youth');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(sam.getByTestId('programme-item')).toHaveCount(9);
  await expect(sheet).toHaveText('2 of 9 confirmed ready · 1 done');

  // Una and Zed (both on the team) see the run sheet and the moderators' notes as it happens; it is saved.
  await expect(
    una.getByTestId('programme-item').filter({ hasText: 'Start: opening prayer' }).getByRole('checkbox'),
  ).toBeChecked();
  await zed.getByRole('tab', { name: 'Programme' }).click();
  await expect(zed.getByTestId('run-sheet')).toHaveText('2 of 9 confirmed ready · 1 done');
  const zInter = zed.getByTestId('programme-item').filter({ hasText: 'Intercession' });
  await expect(zInter).toContainText('Ready');
  await expect(zInter).toContainText('Martin stood in for Mike');
  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Overnight Prayer Programme');
      if (!plan) return null;
      const items = await readAll(`plans/${plan.id}/programme`);
      return items.filter((x) => x.data.done === true).map((x) => /^\d\d:\d\d$/.test(String(x.data.doneAt)));
    })
    .toEqual([true]);
});

test('a project can wait for its target date until its resources are known', async ({ browser }, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Funded project' });
  await dlg.getByLabel('Project', { exact: true }).fill('Church building painting');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Church building painting' })).toBeVisible();
  await expect(pat.getByText('Target date: not set yet (when the resources are ready)')).toBeVisible();
  await expect(pat.getByText('no target date yet')).toBeVisible();
  await expect(pat.getByTestId('task')).toHaveCount(4);
  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Church building painting');
      return plan ? [plan.data.date, (await readAll(`plans/${plan.id}/tasks`)).map((t) => t.data.due)] : null;
    })
    .toEqual([null, [null, null, null, null]]);
});

test('tasks as a tree: items under a task, what each needs, and % done from completed tasks', async ({
  browser,
}, info) => {
  const pat = await as(browser, info.project.use.baseURL, 'pat@example.com');
  await openPlanner(pat);
  await pat.getByRole('button', { name: '+ New plan' }).click();
  const dlg = pat.getByRole('dialog', { name: 'New plan' });
  await dlg.getByLabel('Start from').selectOption({ label: 'Blank plan' });
  await dlg.getByLabel('Event').fill('Youth rally');
  await dlg.getByLabel('Date').fill('2027-03-06');
  await dlg.getByRole('button', { name: 'Start planning' }).click();
  await expect(pat.getByRole('heading', { name: 'Youth rally' })).toBeVisible();
  await pat.getByRole('tab', { name: 'Tasks' }).click();

  const add = async (title: string, under?: string, extra?: { budget?: string; time?: string; who?: string }) => {
    if (under) await pat.getByRole('button', { name: `Add an item under ${under}` }).click();
    else await pat.getByRole('button', { name: '+ Task' }).click();
    const d = pat.getByRole('dialog');
    await d.getByLabel(under ? 'Item' : 'Task', { exact: true }).fill(title);
    if (extra?.budget) await d.getByLabel('Budget (K)').fill(extra.budget);
    if (extra?.time) await d.getByLabel('Time').fill(extra.time);
    if (extra?.who) await pick(d, 'Resources (who)', extra.who);
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(pat.getByTestId('task').filter({ hasText: title }).first()).toBeVisible();
  };
  await add('Make programme');
  await add('Opening prayer', 'Make programme', { time: '19:00', who: 'Una Usher' });
  await add('Opening remarks', 'Make programme');
  await add('Advertise');
  await add('Radio', 'Advertise', { budget: '300' });
  await add('Flyers', 'Advertise', { budget: '150' });

  const row = (t: string) => pat.getByTestId('task').filter({ hasText: t }).first();
  await expect(row('Opening prayer')).toContainText('Resources: Una Usher · Time 19:00');
  await expect(row('Advertise')).toContainText('Budget K 450.00');
  await row('Radio').getByRole('checkbox').check();
  await row('Flyers').getByRole('checkbox').check();
  await expect(row('Advertise').getByTestId('branch-progress')).toHaveText('100% · 2/2');
  await expect(row('Make programme').getByTestId('branch-progress')).toHaveText('0% · 0/2');
  // The plan: completed tasks out of all (the items at the ends of the branches).
  await expect(pat.getByTestId('task-progress')).toContainText('50% done · 2 of 4 tasks');
  await row('Opening prayer').getByRole('button', { name: 'Confirm' }).click();
  await expect(row('Opening prayer').getByRole('button', { name: '✓ Confirmed' })).toBeVisible();

  await expect
    .poll(async () => {
      const plan = (await readAll('plans')).find((p) => p.data.title === 'Youth rally');
      if (!plan) return null;
      const ts = await readAll(`plans/${plan.id}/tasks`);
      const byId = new Map(ts.map((t) => [t.id, t.data]));
      return ts
        .map((t) => [String(t.data.title), t.data.parentId ? String(byId.get(String(t.data.parentId))?.title) : null])
        .sort();
    })
    .toEqual([
      ['Advertise', null],
      ['Flyers', 'Advertise'],
      ['Make programme', null],
      ['Opening prayer', 'Make programme'],
      ['Opening remarks', 'Make programme'],
      ['Radio', 'Advertise'],
    ]);

  // The details card: a leaf's price, quote, the Elders' approval and what it cost; the task above rolls it up.
  await row('Radio').getByRole('button', { name: 'Radio', exact: true }).click();
  const card = pat.getByTestId('node-card');
  await expect(card.getByRole('navigation', { name: 'Path' })).toContainText('Youth rally');
  await expect(card.getByRole('navigation', { name: 'Path' })).toContainText('Advertise');
  await card.getByLabel(/Quote/).fill('Sol Radio rate card, 16 Dec');
  await card.getByRole('button', { name: 'Save price & quote' }).click();
  await expect(card.getByRole('status')).toContainText('ready for Elders');
  await card.getByRole('button', { name: /Approve K 300.00/ }).click();
  await expect(card.getByRole('status')).toHaveText('Approved.');
  await card.getByLabel('Actual cost spent (K)').fill('280');
  await card.getByRole('button', { name: /Mark bought/ }).click();
  await expect(card).toContainText('Bought · Spent K 280.00');
  await card.getByRole('button', { name: 'Advertise' }).click();
  await expect(card).toContainText('Spent');
  await expect(card).toContainText('K 280.00');
  await card.getByRole('button', { name: 'Close' }).click();

  // The budget tab gathers the priced items from the tree.
  await pat.getByRole('tab', { name: 'Budget' }).click();
  const lens = pat.getByTestId('wbs-budget-lens');
  await expect(lens).toContainText('Radio');
  await expect(lens).toContainText('Flyers');
  await expect(lens).toContainText('Spent K 280.00');

  // "Make programme" becomes the Order of Service: the Programme tab runs from its items.
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  await row('Make programme').getByRole('button', { name: 'Edit Make programme' }).click();
  await pat.getByRole('dialog').getByLabel('Order of Service (Programme branch)').check();
  await pat.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await pat.getByRole('tab', { name: 'Programme' }).click();
  const items = pat.getByTestId('programme-item');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText('Opening prayer');
  await expect(pat.getByTestId('run-sheet')).toHaveText('1 of 2 confirmed ready · 0 done');
  const next = pat.getByTestId('up-next');
  await expect(next).toContainText('Opening prayer');
  await next.getByRole('button', { name: '✓ Done' }).click();
  await expect(next).toContainText('Opening remarks');
  await expect(next).toContainText('Not confirmed ready');
  // Months before the day there is no pacing to show.
  await expect(pat.getByTestId('run-pacing')).toHaveCount(0);
  await expect(pat.getByTestId('run-sheet')).toHaveText('1 of 2 confirmed ready · 1 done');
  await pat.getByRole('tab', { name: 'Tasks' }).click();
  await expect(row('Make programme').getByTestId('branch-progress')).toHaveText('50% · 1/2');

  // Removing a task removes its items too (an Elder may, even an approved one).
  await row('Advertise').getByRole('button', { name: 'Remove Advertise' }).click();
  await row('Advertise').getByRole('button', { name: 'Remove Advertise' }).click();
  await expect(pat.getByTestId('task')).toHaveCount(3);
  await expect(pat.getByTestId('task-progress')).toContainText('50% done · 1 of 2 tasks');
  // The Planner list shows the server's summary of the plan, kept up to date from the tasks.
  await pat.getByRole('button', { name: '‹ All plans' }).click();
  // (1 of 2 done, nothing priced once Advertise is gone.)
  const listCard = pat.getByRole('button', { name: /Youth rally/ });
  await expect(listCard).not.toContainText('K 450.00', { timeout: 60_000 });
  await expect(listCard.getByTestId('plan-pct')).toHaveText('50% done');
});
