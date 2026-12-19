import * as assert from 'node:assert/strict';
import { openPanel, panel, section, step } from './boot';
import * as kit from './kit';

section('workflow picker', () => {
  step('keeps the workflow visible through draft startup and delivery', async () => {
    await openPanel();
    await kit.openDraft();
    const slot = panel().locator('#wattach');
    await slot.locator('.fpill').click();
    await slot.locator('.mitem', { hasText: 'smoke workflow' }).click();
    await slot.locator('.wflow.armed').waitFor();

    // Playwright polling can miss a single frame between startup and progress.
    await slot.evaluate((root) => {
      const observer = new MutationObserver(() => {
        const name = root.querySelector('.nm');
        if (!name?.textContent?.includes('smoke workflow') || !name.getBoundingClientRect().width) {
          root.setAttribute('data-lost-name', root.textContent ?? '');
        }
        if (root.querySelector('.wflow.live')) observer.disconnect();
      });
      observer.observe(root, { childList: true, subtree: true });
    });
    await kit.sendDraft('Check the workflow picker');
    await slot.locator('.wflow.live').waitFor();
    assert.equal(await slot.getAttribute('data-lost-name'), null);
  });
});
