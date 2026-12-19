import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { it } from 'node:test';
import { chromium } from 'playwright-core';
import { css } from '../../ui/css/bottom_drawer';
import { tempHome } from '../helpers';

it('keeps the drawer and navigation stationary as detail content changes', async (t) => {
  const local = path.join(await tempHome(), 'AppData', 'Local');
  await fs.mkdir(local, { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', env: { ...process.env, LOCALAPPDATA: local } })
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        error.message.includes("Chromium distribution 'chrome' is not found")
      )
        return;
      throw error;
    });
  if (!browser) return t.skip('env: Chrome unavailable');
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.setContent(`<!doctype html><style>
    body { margin: 0; position: relative; height: 100vh; container-type: inline-size }
    .tall .bddetail > div { height: 1200px }
    ${css}
  </style>
  <div id="bottomdrawer">
    <div id="bottomdrawer-head">Title</div>
    <div id="bottomdrawer-body">
      <div class="bdlist"><button>Settings</button><button>Commands</button></div>
      <div class="bddetail"><div>Details</div></div>
    </div>
  </div>`);
  const drawer = page.locator('#bottomdrawer');
  const navigation = page.locator('.bdlist button').first();
  const detail = page.locator('.bddetail');
  for (const [width, height, expected] of [
    [900, 1000, 450],
    [500, 600, 360],
    [500, 300, 300]
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const mode of [
      'columns agents',
      'workflows',
      'columns routines',
      'columns warm',
      'columns remote',
      'columns awake'
    ]) {
      await drawer.evaluate((el, name) => {
        el.setAttribute('class', name);
      }, mode);
      const before = await navigation.boundingBox();
      assert.equal((await drawer.boundingBox())?.height, expected, mode);
      await drawer.evaluate((el) => {
        el.classList.add('tall');
      });
      assert.deepEqual(await navigation.boundingBox(), before, mode);
      assert.equal((await drawer.boundingBox())?.y, height - expected, mode);
      assert.ok(
        await detail.evaluate((el) => {
          el.scrollTop = 100;
          return el.clientHeight > 0 && el.scrollTop > 0;
        }),
        mode
      );
    }
  }
});
