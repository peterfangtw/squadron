import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as boot from './boot';
import * as kit from './kit';
import * as fixtures from '../harness';

boot.section('composer dropdown borders, in the real IDE', () => {
  boot.step('shares border styling at rest and while each menu is open', async () => {
    await boot.openPanel();
    await kit.openDraft();
    const model = boot.panel().locator('#ctools .fpill.model');
    await model.click();
    await boot
      .panel()
      .locator('.fmenu:not([hidden]) .wp')
      .filter({ hasText: '1M' })
      .first()
      .click();
    const effort = boot.panel().locator('#ctools .fpill.effort');
    await effort.waitFor();
    await kit.composer().focus();

    const read = async (selector: string) =>
      boot
        .panel()
        .locator(selector)
        .evaluate((node) => {
          const css = getComputedStyle(node);
          return {
            color: css.borderTopColor,
            width: css.borderTopWidth,
            style: css.borderTopStyle
          };
        });
    const resting = await read('#ctools .fpill.model');
    assert.deepEqual(resting, await read('#ctools .fpill.effort'));
    const onePixelBorder = await model.evaluate((node) => {
      const reference = document.createElement('span');
      reference.style.borderTop = '1px solid';
      node.append(reference);
      const width = getComputedStyle(reference).borderTopWidth;
      reference.remove();
      return width;
    });
    assert.equal(resting.width, onePixelBorder);
    assert.equal(resting.style, 'solid');
    assert.notEqual(resting.color, 'rgba(0, 0, 0, 0)');
    const run = process.env['SQUADRON_RUN'];
    if (run)
      await boot
        .panel()
        .locator('#composer')
        .screenshot({ path: path.join(run, 'dropdown.png') });

    await model.hover();
    const hovered = await read('#ctools .fpill.model');
    await effort.hover();
    assert.deepEqual(hovered, await read('#ctools .fpill.effort'));
    await boot.panel().locator('#input').hover();
    await model.focus();
    const focused = await read('#ctools .fpill.model');
    await effort.focus();
    assert.deepEqual(focused, await read('#ctools .fpill.effort'));

    await model.click();
    const expanded = await read('#ctools .fpill.model');
    await boot.ctx.page.keyboard.press('Escape');
    await effort.click();
    assert.deepEqual(expanded, await read('#ctools .fpill.effort'));
    await boot.ctx.page.keyboard.press('Escape');
  });

  // jsdom keeps no specificity, so whether a surface rule outranks the action
  // sheet on a rendered button is only settled by the host's own cascade.
  boot.step('paints #send from the action sheet, as a bare fill would be', async () => {
    const paint = await boot
      .panel()
      .locator('#send')
      .evaluate((send) => {
        const keys = [
          'backgroundColor',
          'color',
          'borderTopColor',
          'borderTopStyle',
          'borderTopWidth',
          'filter',
          'opacity',
          'cursor'
        ] as const;
        const read = (node: Element): Record<string, string> => {
          const css = getComputedStyle(node);
          return Object.fromEntries(keys.map((key) => [key, css[key]]));
        };
        // A bare fill beside it, in the same state, inherits the same ground.
        const probe = document.createElement('button');
        probe.className = 'action-fill';
        probe.disabled = (send as HTMLButtonElement).disabled;
        send.after(probe);
        const token = document.createElement('span');
        token.style.backgroundColor = 'var(--av-btn-bg)';
        probe.after(token);
        const result = {
          classes: send.getAttribute('class') ?? '',
          send: read(send),
          probe: read(probe),
          token: getComputedStyle(token).backgroundColor
        };
        probe.remove();
        token.remove();
        return result;
      });
    assert.match(paint.classes, /\baction-fill\b/);
    assert.deepEqual(paint.send, paint.probe);
    assert.equal(paint.send['backgroundColor'], paint.token);
  });

  // jsdom matches neither :hover nor :focus-visible, and lays nothing out, so
  // the layer, the inset ring and the unchanged box are only measurable here.
  boot.step('hovers #send by a layer and focuses it inset, in the same box', async () => {
    const send = boot.panel().locator('#send');
    await kit.composer().pressSequentially('x');
    await boot.panel().locator('#send:not(:disabled)').waitFor();
    const read = () =>
      send.evaluate((node) => {
        const css = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        return {
          backgroundColor: css.backgroundColor,
          backgroundImage: css.backgroundImage,
          boxShadow: css.boxShadow,
          outlineStyle: css.outlineStyle,
          focusVisible: node.matches(':focus-visible'),
          box: [box.x, box.y, box.width, box.height]
        };
      });
    const rest = await read();
    assert.equal(rest.backgroundImage, 'none');

    await send.hover();
    const hovered = await read();
    assert.match(hovered.backgroundImage, /^linear-gradient\(/);
    assert.equal(hovered.backgroundColor, rest.backgroundColor, 'hover repainted the fill');

    await boot.panel().locator('#input').hover();
    // Keyboard modality first, so the scripted focus reads as keyboard focus.
    await boot.ctx.page.keyboard.press('Shift');
    await send.evaluate((node) => (node as HTMLElement).focus());
    const focused = await read();
    assert.equal(focused.focusVisible, true);
    assert.equal(focused.outlineStyle, 'none');
    assert.match(
      focused.boxShadow,
      /^rgba?\([^)]*\) 0px 0px 0px 2px inset, rgba?\([^)]*\) 0px 0px 0px 3px inset$/
    );
    assert.deepEqual(focused.box, rest.box, 'focus moved the button');

    await kit.clearComposer();
  });

  // No shipped button is chosen yet, so two are made by hand. Only Chromium says whether it takes the mark's content syntax.
  boot.step('marks a chosen button with a check, solid or hollow', async () => {
    const read = (kind: string) =>
      boot
        .panel()
        .locator('#composer')
        .evaluate((composer, name) => {
          const button = document.createElement('button');
          button.className = name;
          button.textContent = 'Chosen';
          composer.append(button);
          const paint = () => ({
            fill: getComputedStyle(button).backgroundColor,
            mark: getComputedStyle(button, '::before').content
          });
          const rest = paint();
          button.setAttribute('aria-pressed', 'true');
          const chosen = paint();
          button.remove();
          return { rest, chosen };
        }, kind);
    const solid = await read('action-fill');
    assert.equal(solid.rest.mark, 'none');
    assert.match(solid.chosen.mark, /✓/);
    assert.equal(solid.chosen.fill, solid.rest.fill, 'a solid button keeps its fill');
    const hollow = await read('action-line');
    assert.equal(hollow.rest.mark, 'none');
    assert.match(hollow.chosen.mark, /✓/);
    assert.notEqual(hollow.chosen.fill, hollow.rest.fill, 'a hollow one takes the tone');
  });

  boot.step('keeps the empty code-block hint aligned and unformatted', async () => {
    const hint = boot.panel().locator('.hintghost');
    const read = () =>
      hint.evaluate((node) => {
        const label = node.querySelector('.hintlabel')!;
        const keys = node.querySelector('.hintkeys')!;
        const a = label.getBoundingClientRect();
        const b = keys.getBoundingClientRect();
        // centreDelta, not each mid: the toggle moves the composer and both
        // mids with it. The row is the label, the keys and the gap between them.
        return {
          label: label.textContent,
          labelLeft: a.left,
          keysLeft: b.left,
          centreDelta: (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2,
          font: getComputedStyle(label).fontFamily
        };
      });
    const before = await read();
    assert.equal(before.label, 'Describe a task…');
    assert.ok(Math.abs(before.centreDelta) < 2, `centres differ by ${before.centreDelta}`);
    assert.ok(
      before.keysLeft > before.labelLeft,
      `keys at ${before.keysLeft}, label at ${before.labelLeft}`
    );
    await boot.panel().locator('#formatbar [data-format="codeBlock"]').click();
    assert.deepEqual(await read(), before);
    const code = boot.panel().locator('#input pre');
    assert.equal(
      await code.evaluate((node) => getComputedStyle(node).backgroundColor),
      'rgba(0, 0, 0, 0)'
    );
    const run = process.env['SQUADRON_RUN'];
    if (run)
      await boot
        .panel()
        .locator('#composer')
        .screenshot({ path: path.join(run, 'composer-hint.png') });
    await kit.composer().pressSequentially('const n = 1;');
    assert.equal(await hint.isVisible(), false);
    assert.notEqual(
      await code.evaluate((node) => getComputedStyle(node).backgroundColor),
      'rgba(0, 0, 0, 0)'
    );
  });

  // The host's webview stylesheet fills every blockquote, which jsdom never
  // loads: only here does the quote's paint meet it.
  boot.step('quotes the caret line as a bar, over the host stylesheet', async () => {
    await kit.clearComposer();
    if (await boot.panel().locator('#input pre').isVisible()) {
      await boot.panel().locator('#formatbar [data-format="codeBlock"]').click();
    }
    const box = kit.composer();
    await box.pressSequentially('line1');
    await box.press('Shift+Enter');
    await box.pressSequentially('line2');
    await box.press('Shift+Enter');
    await box.pressSequentially('line3');
    await box.press('ArrowUp');
    await boot.panel().locator('#formatbar [data-format="blockquote"]').click();

    const quote = boot.panel().locator('#input blockquote');
    assert.equal(await quote.count(), 1);
    assert.equal(await quote.textContent(), 'line2');
    assert.equal(await kit.composerValue(), 'line1\n\n> line2\n\nline3');
    const paint = await quote.evaluate((node) => {
      const bar = getComputedStyle(node, '::before');
      return {
        fill: getComputedStyle(node).backgroundColor,
        bar: bar.width,
        barFill: bar.backgroundColor
      };
    });
    assert.equal(paint.fill, 'rgba(0, 0, 0, 0)');
    assert.equal(paint.bar, '4px');
    assert.notEqual(paint.barFill, 'rgba(0, 0, 0, 0)');
    const run = process.env['SQUADRON_RUN'];
    if (run)
      await boot
        .panel()
        .locator('#composer')
        .screenshot({ path: path.join(run, 'composer-quote.png') });
    await kit.clearComposer();
  });

  boot.step('keeps duplicate session IDs visible and clears across a pending rename', async () => {
    await boot.holdingHostState(async () => {
      const panel = boot.panel();
      const push = async (name: string) => {
        const sessions = [101, 102].map((pid) => fixtures.cardView({ pid, name }));
        const state = fixtures.stateMessage([fixtures.groupView({ sessions })]);
        await panel.locator('body').evaluate((_, data) => {
          window.dispatchEvent(new MessageEvent('message', { data }));
        }, state);
      };
      await push('Review changes to authentication settings '.repeat(5));
      await kit.openDraft();
      const trigger = panel.locator('#join-family .fpill');
      await trigger.click();
      const menu = panel.locator('body > .pmenu:not([hidden])');
      const fits = await menu.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= window.innerWidth;
      });
      assert.ok(fits);
      const rows = menu.locator('.mitem');
      assert.match(await rows.nth(0).innerText(), /^\(#101\)/);
      assert.match(await rows.nth(1).innerText(), /^\(#102\)/);
      await rows.first().click();
      await trigger.click();
      await push('Short');
      await panel.locator('[aria-label="Clear session grouping"]').click({ delay: 50 });
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.equal(await trigger.locator('.nm').textContent(), 'Group sessions');
    });
  });

  boot.step(
    'keeps long picker selections and their clear actions inside each outline',
    async () => {
      await boot.holdingHostState(async () => {
        const panel = boot.panel();
        const name = 'Review composer suggestions '.repeat(6);
        const state = fixtures.stateMessage(
          [fixtures.groupView({ sessions: [fixtures.cardView({ pid: 101, name })] })],
          { workflows: [fixtures.workflowView({ label: name })] }
        );
        await panel.locator('body').evaluate((_, data) => {
          window.dispatchEvent(new MessageEvent('message', { data }));
        }, state);
        await kit.openDraft();
        await panel.locator('#join-family .fpill').click();
        await panel.locator('body > .pmenu:not([hidden]) .mitem').first().click();
        await panel.locator('#wattach .fpill').click();
        await panel.locator('#wattach .mitem').filter({ hasText: 'Review composer' }).click();
        const overflow = await panel.locator('#dock').evaluate((dock) => {
          const saved = dock.style.cssText;
          try {
            dock.style.maxWidth = 'none';
            return [280, 529, 760].filter((width) => {
              dock.style.width = width + 'px';
              return ['#join-family .fwrap', '#wattach .armed'].some((selector) => {
                const picker = dock.querySelector(selector)!;
                const box = picker.getBoundingClientRect();
                const clear = picker.querySelector('.icon, .drop')!.getBoundingClientRect();
                return (
                  picker.scrollWidth > picker.clientWidth + 1 ||
                  clear.right > box.right ||
                  clear.bottom > box.bottom ||
                  box.height > 29
                );
              });
            });
          } finally {
            dock.style.cssText = saved;
          }
        });
        assert.deepEqual(overflow, []);
        await panel.locator('#join-family .icon').click();
        await panel.locator('#wattach .armed .drop').click();
        await panel.locator('#join-family .fpill').getByText('Group sessions').waitFor();
        await panel.locator('#wattach .fpill').getByText('Apply workflow…').waitFor();
      });
    }
  );

  boot.step('keeps both selectors above the visible formatting toolbar', async () => {
    const panel = boot.panel();
    await kit.openDraft();
    const layout = await panel.locator('#dock').evaluate((dock) => {
      const saved = dock.style.cssText;
      try {
        dock.style.maxWidth = 'none';
        const box = (selector: string) => dock.querySelector(selector)!.getBoundingClientRect();
        return [584, 280].map((width) => {
          dock.style.width = width + 'px';
          const group = box('#join-family .fpill');
          const workflow = box('#wattach .fpill');
          const toolbar = box('#formatbar');
          const composer = box('#composer');
          return {
            width: composer.width,
            height: composer.height,
            aligned: group.top === workflow.top && group.right <= workflow.left,
            visible:
              toolbar.height > 0 &&
              toolbar.top >= workflow.bottom &&
              toolbar.bottom <= box('#input').top,
            fits: workflow.right <= composer.right && group.left >= composer.left
          };
        });
      } finally {
        dock.style.cssText = saved;
      }
    });
    assert.deepEqual(
      layout.map((size) => Math.round(size.width)),
      [584, 280]
    );
    for (const size of layout) {
      assert.ok(size.aligned && size.visible && size.fits, JSON.stringify(size));
    }
    assert.ok(layout[0]!.height <= 175, JSON.stringify(layout));
  });

  boot.step('opens both composer pickers toward the roomier viewport edge', async () => {
    for (const slot of ['#join-family', '#wattach']) {
      const sides = await boot
        .panel()
        .locator(slot + ' .fwrap')
        .evaluate((wrap) => {
          const saved = wrap.style.cssText;
          const trigger = wrap.querySelector<HTMLButtonElement>('.fpill')!;
          try {
            wrap.style.position = 'fixed';
            return ['30vh', '65vh'].map((top) => {
              wrap.style.top = top;
              trigger.click();
              const anchor = trigger.getBoundingClientRect();
              const menu = document.querySelector('.pmenu:not([hidden])')!.getBoundingClientRect();
              trigger.click();
              if (menu.top < 5 || menu.bottom > window.innerHeight - 5) return 'clipped';
              if (menu.bottom <= anchor.top) return 'top';
              if (menu.top >= anchor.bottom) return 'bottom';
              return 'overlap';
            });
          } finally {
            wrap.style.cssText = saved;
          }
        });
      assert.deepEqual(sides, ['bottom', 'top'], slot);
    }
  });

  boot.step('keeps a wide workflow menu in view on either side', async () => {
    const edges = await boot
      .panel()
      .locator('#dock')
      .evaluate((dock) => {
        const saved = dock.style.cssText;
        const trigger = dock.querySelector<HTMLButtonElement>('#wattach .fpill')!;
        const menu = dock.querySelector<HTMLElement>('#wattach .fmenu')!;
        const menuStyle = menu.style.cssText;
        try {
          dock.style.position = 'fixed';
          dock.style.width = '280px';
          menu.style.width = '320px';
          return ['left', 'right'].map((side) => {
            dock.style.left = side === 'left' ? '0' : 'auto';
            dock.style.right = side === 'right' ? '0' : 'auto';
            trigger.click();
            const rect = menu.getBoundingClientRect();
            trigger.click();
            return {
              side,
              left: rect.left,
              right: window.innerWidth - rect.right,
              width: rect.width
            };
          });
        } finally {
          menu.style.cssText = menuStyle;
          dock.style.cssText = saved;
        }
      });
    for (const menu of edges) {
      assert.ok(menu.width > 0 && menu.left >= 0 && menu.right >= 0, JSON.stringify(menu));
    }
  });

  // jsdom's cascade is source order; only Chromium's specificity says which
  // radius wins, and only a real hover paints the fill.
  boot.step('fills each hovered segment to the frame it sits in', async () => {
    await boot.holdingHostState(async () => {
      const panel = boot.panel();
      const sessions = [101, 102].map((pid) => fixtures.cardView({ pid }));
      await panel.locator('body').evaluate(
        (_, data) => {
          window.dispatchEvent(new MessageEvent('message', { data }));
        },
        fixtures.stateMessage([fixtures.groupView({ sessions })])
      );
      await kit.openDraft();
      await panel.locator('#join-family .fpill').click();
      await panel.locator('body > .pmenu:not([hidden]) .mitem').first().click();
      await panel.locator('#join-family .icon').waitFor();

      const read = (selector: string) =>
        panel.locator(selector).evaluate((node) => {
          const css = getComputedStyle(node);
          return {
            corners: [
              css.borderTopLeftRadius,
              css.borderTopRightRadius,
              css.borderBottomRightRadius,
              css.borderBottomLeftRadius
            ].join(' '),
            fill: css.backgroundColor
          };
        });
      const segments: [string, string][] = [
        ['#join-family .fpill', '5px 0px 0px 5px'],
        ['#join-family .icon', '0px 5px 5px 0px'],
        ['#ctools .fpill.model', '6px 6px 6px 6px']
      ];
      for (const [selector, corners] of segments) {
        await panel.locator('#input').hover();
        const resting = await read(selector);
        assert.equal(resting.corners, corners, selector);
        await panel.locator(selector).hover();
        assert.notEqual((await read(selector)).fill, resting.fill, `${selector} fills on hover`);
      }
      const run = process.env['SQUADRON_RUN'];
      if (run) {
        await panel.locator('#join-family .fpill').hover();
        await panel.locator('#composer').screenshot({ path: path.join(run, 'segments.png') });
      }
      await panel.locator('#join-family .icon').click();
      await panel.locator('#join-family .fpill').getByText('Group sessions').waitFor();
    });
  });
});
