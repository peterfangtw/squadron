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
const replyRow = () => sheet().getByRole('button', { name: 'Reply suggestions', exact: true });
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
    .locator('.bddetail .summary', { hasText: want ? '13 of 13 available' : '2 of 13 available' })
    .waitFor({ timeout: 10_000 });
}

boot.section('Agents on the bottom drawer, in the real IDE', () => {
  before(async () => {
    await boot.openPanel();
  });

  boot.step('the hub word opens the Agents drawer', async () => {
    await openAgents();
    assert.equal(await sheet().locator('#bottomdrawer-head .ttl').textContent(), 'Agents');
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
      assert.equal(await detail().locator('.column-title').textContent(), 'Commands');
      await row.focus();
      await row.press('Enter');
      const back = detail().getByRole('button', { name: 'Back to commands' });
      await back.waitFor();
      const [rowBox, detailBox] = await Promise.all([row.boundingBox(), detail().boundingBox()]);
      assert.ok(rowBox && detailBox && rowBox.x + rowBox.width <= detailBox.x);
      assert.equal(await back.evaluate((node) => node === node.ownerDocument.activeElement), true);
      await back.press('Space');
      assert.equal(await detail().locator('.column-title').textContent(), 'Commands');
      assert.equal(await row.evaluate((node) => node === node.ownerDocument.activeElement), true);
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
