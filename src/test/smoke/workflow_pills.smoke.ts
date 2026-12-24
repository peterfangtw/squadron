import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { before } from 'node:test';
import type { Locator } from 'playwright-core';
import { ctx, openPanel, panel, section, step } from './boot';
import {
  composer,
  composerPills,
  composerValue,
  dockReady,
  endCard,
  openDraft,
  pids,
  waitForNewPid
} from './kit';

/** What only a real cascade answers: the glyph's box and its mask, loaded past the CSP. */
async function mark(pill: Locator): Promise<{ width: number; masked: boolean; text: number }> {
  return pill.evaluate((node) => {
    const style = getComputedStyle(node, '::before');
    return {
      width: parseFloat(style.width),
      masked: (style.maskImage || style.webkitMaskImage).startsWith('url("data:image/svg+xml'),
      text: node.getBoundingClientRect().width
    };
  });
}

section('Workflow mention pills in stock VS Code', () => {
  before(openPanel);

  step('picks a workflow by keyboard, sends its reference and draws the same pill', async () => {
    await openDraft();
    await composer().click();
    await composer().pressSequentially('@workflow:smoke-f');
    const row = panel().locator('#mentionmenu:not([hidden]) .mnrow.on', {
      hasText: 'smoke workflow'
    });
    await row.waitFor({ timeout: 30_000 });
    await composer().press('Enter');

    const chip = composerPills('workflow');
    await chip.waitFor();
    assert.equal(await chip.textContent(), '@smoke workflow');
    assert.equal(
      (await composerValue()).trim(),
      'the "smoke workflow" workflow (--workflow-id smoke-flow)'
    );
    assert.equal(await panel().locator('#wattach .wflow.armed').count(), 0, 'nothing is applied');
    const inBox = await mark(chip);
    assert.ok(inBox.masked && inBox.width >= 10, JSON.stringify(inBox));

    const before = await pids();
    await composer().press('Enter');
    const pid = await waitForNewPid(before);
    try {
      await dockReady();
      const pill = panel().locator('#thread .turn.user .sref.workflow').first();
      await pill.waitFor({ timeout: 30_000 });
      assert.equal(await pill.textContent(), '@smoke workflow');
      const inThread = await mark(pill);
      assert.ok(inThread.masked && inThread.width >= 10, JSON.stringify(inThread));
      await ctx.page.screenshot({
        path: path.join(process.env['SQUADRON_RUN'] ?? ctx.home, 'workflow-pills.png')
      });
    } finally {
      await endCard(pid);
    }
  });
});
