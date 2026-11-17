import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as boot from './boot';
import * as fixtures from '../harness';

boot.section('account layout in a split IDE pane', () => {
  boot.step('groups resets with usage and reflows without losing account details', async () => {
    await boot.openPanel();
    const label = 'alexandra.morgan+engineering@international-example.com';
    await boot.holdingHostState(async () => {
      await boot
        .panel()
        .locator('body')
        .evaluate(
          (_, data) => {
            window.dispatchEvent(new MessageEvent('message', { data }));
          },
          fixtures.stateMessage([], {
            accounts: [
              {
                brand: 'claude',
                name: 'Claude',
                mark: 'claude',
                state: 'signed_in',
                label,
                detail: 'Claude',
                plan: 'Ultra',
                usage: {
                  at: Date.now(),
                  windows: [
                    { id: 'session', short: '5h', pct: 12 },
                    {
                      id: 'weekly',
                      short: 'wk',
                      pct: 48,
                      resetsAt: Math.floor(Date.now() / 1000) + 234000
                    }
                  ]
                }
              }
            ]
          })
        );
      await boot.panel().locator('#nav .gear').click();
      const settings = boot.panel().locator('#settings');
      await settings.getByRole('tab', { name: 'Accounts', exact: true }).click();
      const frame = boot.ctx.page
        .frameLocator('iframe.webview.ready')
        .last()
        .locator('iframe#active-frame');
      const originalStyle = await frame.getAttribute('style');
      try {
        const email = settings.locator('.acct .pl');
        await email.hover();
        const tooltip = boot.panel().locator('.tip');
        await tooltip.waitFor();
        assert.equal(await tooltip.textContent(), label);
        const aboveModal = await tooltip.evaluate((node) => {
          const original = node.style.pointerEvents;
          node.style.pointerEvents = 'auto';
          const box = node.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          node.style.pointerEvents = original;
          return node.contains(hit);
        });
        assert.equal(aboveModal, true, 'full address tooltip is hidden behind the native modal');
        const tooltipRun = process.env['SQUADRON_RUN'];
        if (tooltipRun)
          await settings.screenshot({ path: path.join(tooltipRun, 'accounts-tooltip.png') });
        await settings.getByRole('heading', { name: 'Accounts', exact: true }).hover();
        for (const width of [1000, 680, 520, 360, 1000]) {
          await frame.evaluate((node, width) => {
            node.style.setProperty('width', width + 'px', 'important');
          }, width);
          await settings.evaluate(
            () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
          );
          const read = await settings.evaluate((dialog) => {
            const row = dialog.querySelector('.acct')!;
            const email = row.querySelector<HTMLElement>('.pl')!;
            const rect = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
            const usage = rect('.account-usage');
            const figure = rect('.win:last-child .wv');
            const resetText = document.createRange();
            resetText.selectNodeContents(row.querySelector('.wl')!);
            const reset = resetText.getBoundingClientRect();
            const action = rect('.act');
            const identity = rect('.id');
            const page = row.closest('.settings-page')!;
            return {
              width: innerWidth,
              resetGap: reset.left - figure.right,
              actionGap: action.left - usage.right,
              usageBelow: usage.top >= identity.bottom,
              actionBelow: action.top >= usage.bottom,
              tabsHorizontal:
                getComputedStyle(dialog.querySelector('.settings-tabs')!).flexDirection === 'row',
              emailClipped: email.scrollWidth > email.clientWidth,
              emailEllipsis: getComputedStyle(email).textOverflow,
              pageOverflow: page.scrollWidth > page.clientWidth,
              actionContained: action.right <= dialog.getBoundingClientRect().right,
              resetContained: reset.right <= page.getBoundingClientRect().right
            };
          });
          console.log('account layout', width, read);
          const run = process.env['SQUADRON_RUN'];
          if (run) await settings.screenshot({ path: path.join(run, `accounts-${width}.png`) });
          assert.equal(read.width, width);
          assert.ok(
            read.resetGap >= 0 && read.resetGap <= 16,
            `reset detached from usage at ${width}px: ${read.resetGap}`
          );
          if (width > 760) assert.ok(read.actionGap >= 48, 'Sign out needs separation from usage');
          assert.equal(read.usageBelow, width <= 760, `usage position at ${width}px`);
          assert.equal(read.tabsHorizontal, width <= 580, `tabs at ${width}px`);
          assert.equal(read.actionBelow, width <= 460, `action position at ${width}px`);
          assert.equal(read.emailClipped, true, 'the address must exercise truncation');
          assert.equal(read.emailEllipsis, 'ellipsis');
          assert.equal(read.pageOverflow, false, `page overflow at ${width}px`);
          assert.equal(read.actionContained, true);
          assert.equal(read.resetContained, true);
        }
      } finally {
        await frame.evaluate((node, style) => {
          if (style === null) node.removeAttribute('style');
          else node.setAttribute('style', style);
        }, originalStyle);
        await settings.locator('.settings-close').click();
      }
    });
  });
});
