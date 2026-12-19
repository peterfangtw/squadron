import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { before } from 'node:test';
import * as platform from '../../core/platform';
import * as boot from './boot';

/**
 * Agents on the bottom drawer, where jsdom has no layout and no host. The hub
 * word is reachable by pointer and raises the drawer, and Orchestration,
 * pressed there, lands in this profile's settings through the host's
 * `setFlag`. What the drawer draws for each value is `agents_sheet.test.ts`.
 */

const word = () => boot.panel().locator('#bottomhub .agents-tab');
const sheet = () => boot.panel().locator('#bottomdrawer');
const replyRow = () => sheet().getByRole('button', { name: /^Reply suggestions beta$/i });
const detail = () => sheet().locator('.bddetail');
const orchestration = () => sheet().getByRole('switch', { name: /^Orchestration\b/ });

async function openAgents(): Promise<void> {
  // The bar is not a control while the drawer is up.
  if (
    await boot
      .panel()
      .locator('#bottomdrawer.agents')
      .isVisible()
      .catch(() => false)
  )
    return;
  if (!(await word().isVisible())) await boot.panel().locator('#bottomhub-more').click();
  // A plain click, with no `force`: Playwright refuses a target another box
  // covers, which is the reachability the case is about.
  await word().click();
  await sheet().waitFor({ state: 'visible', timeout: 10_000 });
  await boot.panel().locator('#bottomdrawer.agents').waitFor({ state: 'visible', timeout: 10_000 });
}

/** What the host wrote to this profile's User settings for one key. */
async function waitSetting(key: string, want: unknown): Promise<void> {
  const file = path.join(boot.ctx.profile, 'data', 'User', 'settings.json');
  const start = Date.now();
  let last: unknown = 'missing';
  while (Date.now() - start < 15_000) {
    try {
      last = (JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>)[key];
      if (isDeepStrictEqual(last, want)) return;
    } catch (why) {
      last = String(why);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.fail(
    `${key} stayed ${JSON.stringify(last)} in settings.json, wanted ${JSON.stringify(want)}`
  );
}

async function flip(want: boolean): Promise<void> {
  await orchestration().click();
  await orchestration()
    .and(boot.panel().locator(`[aria-checked="${want}"]`))
    .waitFor({ timeout: 10_000 });
  await waitSetting('squadron.orchestrators.enabled', want);
  // The pushed flag, not the flip: the count follows the host's answer.
  await sheet()
    .locator('.bdlist .commands .d', { hasText: want ? '13 of 13 available' : '2 of 13 available' })
    .waitFor({ state: 'attached', timeout: 10_000 });
}

boot.section('Agents on the bottom drawer, in the real IDE', () => {
  before(async () => {
    await boot.openPanel();
  });

  boot.step('the hub word opens the Agents drawer', async () => {
    await openAgents();
    assert.equal(await sheet().locator('#bottomdrawer-head .ttl').textContent(), 'Agents');
  });

  boot.step('keeps navigation in place when switching Agents sections', async () => {
    await openAgents();
    const settings = sheet().locator('.bdlist .settings');
    await settings.click();
    await detail().locator('.dual-config').waitFor();
    const frame = await sheet().boundingBox();
    const row = await settings.boundingBox();
    assert.ok(frame && row);
    await sheet().locator('.bdlist .commands').click();
    await detail().locator('.group.gated').waitFor();
    assert.deepEqual(await sheet().boundingBox(), frame);
    assert.deepEqual(await settings.boundingBox(), row);
    await settings.click();
  });

  boot.step('opens model and effort choices over Agents', async () => {
    await openAgents();
    const settings = sheet();
    await sheet().locator('.bdlist .commands').click();
    await detail().locator('.group.gated').waitFor();
    await sheet().locator('.bdlist .settings').click();
    await detail().locator('.dual-config').waitFor();
    const row = settings.locator('.mrow', { hasText: 'Default model' });
    await row.click();
    const fly = boot.panel().locator('.fmenu.fly:not([hidden])');
    await fly.waitFor({ state: 'visible', timeout: 20_000 });
    const [flyBox, menuBox] = await Promise.all([fly.boundingBox(), settings.boundingBox()]);
    assert.ok(flyBox && menuBox, 'the drawer and choices are on screen');
    assert.ok(flyBox.x + flyBox.width > menuBox.x && flyBox.x < menuBox.x + menuBox.width);
    assert.ok(flyBox.height > 0);
    await fly.locator('.wp.on').click({ trial: true });
    const pair = settings.locator('.dual-config .mrow');
    assert.equal(await pair.count(), 2);
    const first = await pair.nth(0).boundingBox();
    const second = await pair.nth(1).boundingBox();
    assert.ok(first && second && Math.abs(first.y - second.y) < 2, 'model and effort share a row');

    // The pick states itself in one cue — a fill, no rail beside it — so a fill
    // that fails to paint leaves a menu saying nothing about what is in force.
    // Only a host can answer that: the value is a color-mix of a theme
    // variable, and jsdom resolves neither.
    //
    // **On the pill, not the row.** Since shape B the model flyout draws one
    // row per model and one `.wp` per window, and the tick that means "this
    // start" is the pill's. No row here is `.pick` or `.on` any more — the row
    // wears `.lit`, which is the same fill at 10% and is not what a reader
    // reads a *pick* off. Same claim, at the scale the pick moved to.
    //
    // The setting is unset here, so the pill that is on is the one `''`
    // resolves to — the first window of the first current model of the brand.
    const painted = await fly.evaluate((menu) => {
      const on = menu.querySelector('.wp.on');
      const off = menu.querySelector('.wp:not(.on)');
      if (!on || !off) return null;
      const bg = (node: Element): string => getComputedStyle(node).backgroundColor;
      return { on: bg(on), off: bg(off) };
    });
    assert.ok(painted, 'the flyout drew no picked window and unpicked window to compare');
    assert.notEqual(
      painted.on,
      painted.off,
      `the picked window paints ${painted.on}, as every other one does`
    );
    // The inverted case, which notEqual above cannot tell from the right one:
    // a picked pill painting nothing while its neighbours paint something.
    assert.ok(
      !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(painted.on),
      'the picked window paints no background at all'
    );

    // Shut without picking. Every row here writes a real model **and window**
    // to the shared smoke profile — which the owned-session file then starts a
    // session under, and which the draft cases below open their pill on.
    // Escape keeps this case about placement, which is all it ever claimed to
    // be.
    await fly.press('Escape');
    await fly.waitFor({ state: 'hidden', timeout: 10_000 });
    assert.ok(await settings.isVisible(), 'Escape closes only the choices');
    await pair.nth(1).click();
    await fly.locator('.mitem.pick').first().waitFor({ state: 'visible' });
    await fly.press('Escape');
    await settings.locator('#bottomdrawer-close').click();
    await settings.waitFor({ state: 'hidden', timeout: 10_000 });
  });

  boot.step('Orchestration flips through the host into settings.json', async () => {
    await openAgents();
    const was = (await orchestration().getAttribute('aria-checked')) === 'true';
    await flip(!was);
    await flip(was);
    await boot.panel().locator('body').press('Escape');
    await sheet().waitFor({ state: 'hidden', timeout: 5_000 });
  });

  boot.step('reply worker pills share a row and open menus above the drawer', async () => {
    await openAgents();
    const row = replyRow();
    const toggle = detail().getByRole('switch', { name: /Enable reply suggestions/ });
    const model = detail().getByRole('button', { name: /^Worker model:/ });
    const effort = detail().getByRole('button', { name: /^Worker effort:/ });
    const menu = boot.panel().getByRole('menu');
    const enabledKey = 'squadron.replySuggestions.enabled';
    const workerKey = 'squadron.replySuggestions.worker';
    if (!platform.select({ darwin: () => true, win32: () => false, posix: () => false })) {
      assert.equal(await row.count(), 0);
      return;
    }
    try {
      assert.equal(await detail().locator('.column-title').textContent(), 'Settings');
      await row.focus();
      await row.press('Enter');
      const commands = sheet().locator('.bdlist .commands');
      await toggle.waitFor();
      const [rowBox, detailBox] = await Promise.all([row.boundingBox(), detail().boundingBox()]);
      assert.ok(
        rowBox &&
          detailBox &&
          (rowBox.x + rowBox.width <= detailBox.x || rowBox.y + rowBox.height <= detailBox.y)
      );
      assert.equal(await row.evaluate((node) => node === node.ownerDocument.activeElement), true);
      await commands.press('Space');
      assert.equal(await detail().locator('.column-title').textContent(), 'Commands');
      assert.equal(
        await commands.evaluate((node) => node === node.ownerDocument.activeElement),
        true
      );
      await row.press('Enter');
      await toggle.click();
      await waitSetting(enabledKey, true);
      const [modelBox, effortBox] = await Promise.all([model.boundingBox(), effort.boundingBox()]);
      assert.ok(modelBox && effortBox);
      assert.ok(Math.abs(modelBox.y - effortBox.y) <= 1);
      assert.ok(modelBox.x + modelBox.width <= effortBox.x);
      assert.ok(modelBox.height >= 24 && effortBox.height >= 24);
      await effort.press('Enter');
      await menu.getByRole('menuitemradio', { name: 'medium' }).click();
      await waitSetting(workerKey, { model: 'claude-sonnet-5-5', effort: 'medium' });
      await effort.locator('.nm', { hasText: 'medium' }).waitFor();
      await model.click();
      const haiku = menu.getByRole('menuitemradio', { name: /Haiku 5\.5/ });
      await haiku.waitFor();
      const [triggerBox, menuBox] = await Promise.all([model.boundingBox(), menu.boundingBox()]);
      assert.ok(triggerBox && menuBox);
      assert.ok(
        menuBox.x < triggerBox.x + triggerBox.width && menuBox.x + menuBox.width > triggerBox.x
      );
      assert.ok(
        menuBox.y + menuBox.height <= triggerBox.y || menuBox.y >= triggerBox.y + triggerBox.height
      );
      await haiku.click();
      await waitSetting(workerKey, { model: 'claude-haiku-5-5', effort: 'low' });
      await model.locator('.nm', { hasText: 'Haiku 5.5' }).waitFor();
      await effort.locator('.nm', { hasText: 'low' }).waitFor();
      await boot.patchSettings({ [workerKey]: { model: 'claude-haiku-5-5', effort: 'medium' } });
      await model.locator('.nm', { hasText: 'Sonnet 5.5' }).waitFor();
      await effort.locator('.nm', { hasText: 'low' }).waitFor();
    } finally {
      await boot.patchSettings({ [enabledKey]: undefined, [workerKey]: undefined });
      await sheet().locator('#bottomdrawer-close').click();
      await sheet().waitFor({ state: 'hidden', timeout: 5_000 });
    }
  });

  boot.step('worker idle timeout reaches user settings and follows external edits', async () => {
    await openAgents();
    const field = detail().getByRole('textbox', { name: 'Worker idle timeout' });
    if (!platform.select({ darwin: () => true, win32: () => false, posix: () => false })) {
      assert.equal(await field.count(), 0);
      return;
    }
    const key = 'squadron.replySuggestions.idleSeconds';
    try {
      await replyRow().click();
      await field.click();
      assert.equal(await field.inputValue(), '30');
      await field.fill('75');
      await field.press('Enter');
      await waitSetting(key, 75);
      await boot.patchSettings({ [key]: 60 });
      await sheet().locator('input[aria-label="Worker idle timeout"][data-value="60"]').waitFor();
      assert.equal(await field.inputValue(), '60');
    } finally {
      await boot.patchSettings({ [key]: undefined });
      if (await sheet().isVisible()) await sheet().locator('#bottomdrawer-close').click();
    }
  });
});
