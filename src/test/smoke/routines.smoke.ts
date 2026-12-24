import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { before } from 'node:test';
import { writeJson } from '../helpers';
import * as platform from '../../core/platform';
import * as boot from './boot';
import * as kit from './kit';
import type * as types from '../../core/routines/types';

async function saved(): Promise<types.Repository | undefined> {
  const root = path.join(boot.homeDir(), '.squadron', 'routines');
  try {
    for (const directory of await fs.readdir(root)) {
      try {
        return JSON.parse(
          await fs.readFile(path.join(root, directory, 'state.json'), 'utf8')
        ) as types.Repository;
      } catch {
        /* A mutation can be in flight. */
      }
    }
  } catch {
    /* No routine has been saved yet. */
  }
  return undefined;
}

boot.section(
  'repository routines through the native host',
  () => {
    let run: types.Attempt;
    let prior: Set<string>;
    before(async () => {
      for (let index = 0; index < 16; index++)
        await writeJson(
          path.join(boot.homeDir(), '.squadron', 'workflows', `routine-${index}.json`),
          {
            schema: 1,
            id: `routine-${index}`,
            label: `Routine workflow ${index}`,
            steps: [{ id: 'review', label: 'Review', prompt: 'Review the changes' }]
          }
        );
      await boot.openPanel();
      prior = await kit.pids();
      await kit.openDraft();
    });

    boot.step('opens Routines without a beta badge', async () => {
      await boot.panel().locator('.routines-tab').click();
      const head = boot.panel().locator('#bottomdrawer-head');
      await head.locator('.ttl').filter({ hasText: 'Routines' }).waitFor();
      assert.equal(await head.locator('.tag').count(), 0);
      await head.locator('.x').click();
    });

    boot.step('deletes an unsaved draft from its row and offers it no run', async () => {
      await boot.panel().locator('.routines-tab').click();
      await boot.panel().locator('#bottomdrawer .wsnew').click();
      await boot.panel().locator('.routine-name').waitFor({ state: 'visible' });
      assert.equal(await boot.panel().locator('[data-routine-run]').isVisible(), false);
      const draft = boot.panel().locator('.routine-row', { hasText: 'Unsaved draft' });
      const remove = draft.getByRole('button', { name: 'Delete New routine' });
      const box = await remove.boundingBox();
      assert.ok(box && box.width >= 24 && box.height >= 24, 'The draft delete is a usable target');
      await remove.click();
      await draft.locator('.routine-delete .del-yes').click();
      await draft.waitFor({ state: 'detached' });
      await boot.panel().locator('#bottomdrawer-head .x').click();
    });

    boot.step(
      'mounts the shared input beside chat and saves a reminder without starting anything',
      async () => {
        await kit.composer().fill('Unsent chat beside the recurring work');
        await boot.panel().locator('.routines-tab').click();
        await boot.panel().locator('#bottomdrawer .wsnew').click();
        await boot.panel().locator('.routine-name').fill('Recurring review smoke');
        const taskInput = boot.panel().locator('.routine-input .compose-editor');
        const taskEditor = boot.panel().locator('.routine-input .ProseMirror');
        const compact = await taskInput.evaluate((node) => ({
          height: node.getBoundingClientRect().height,
          line: Number.parseFloat(getComputedStyle(node).lineHeight)
        }));
        assert.ok(compact.height <= compact.line * 2, 'An empty task starts compact');
        await taskEditor.fill(Array.from({ length: 20 }, (_, i) => `Task line ${i}`).join('\n'));
        const expanded = await taskInput.evaluate((node) => ({
          height: node.getBoundingClientRect().height,
          client: node.clientHeight,
          scroll: node.scrollHeight
        }));
        assert.ok(expanded.height > compact.height, 'The input grows with its content');
        assert.ok(expanded.scroll > expanded.client, 'Long tasks scroll inside the input');
        await taskEditor.fill('');
        assert.ok(
          (await taskInput.boundingBox())!.height <= compact.height + 1,
          'Clearing the task restores its compact height'
        );
        await boot.panel().locator('.routine-name').focus();
        const shell = boot.panel().locator('.routine-input .shell');
        const shellBox = await shell.boundingBox();
        assert.ok(shellBox);
        await shell.click({ position: { x: shellBox.width / 2, y: shellBox.height - 3 } });
        assert.equal(await taskEditor.evaluate((node) => node === document.activeElement), true);
        await boot.ctx.page.keyboard.type('Typed from blank space');
        assert.equal(await taskEditor.innerText(), 'Typed from blank space');
        await boot
          .panel()
          .locator('.routine-input .ProseMirror')
          .fill('Review dependencies and report findings');
        for (const selector of ['.compose-workflow .fpill', '.compose-tools .model']) {
          const trigger = boot.panel().locator(`.routine-input ${selector}`);
          await trigger.click();
          const anchor = await trigger.evaluate((node) => {
            const { top, bottom } = node.getBoundingClientRect();
            return { top, bottom };
          });
          const menu = boot.panel().locator('.fmenu:not([hidden])');
          const geometry = await menu.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const { clientWidth, clientHeight } = document.documentElement;
            const first = node.querySelector('button, input, .mitem')!;
            const hit = first.getBoundingClientRect();
            return {
              top: box.top,
              bottom: box.bottom,
              height: box.height,
              left: box.left,
              right: box.right,
              clientWidth,
              clientHeight,
              reachable: node.contains(
                document.elementFromPoint(hit.left + hit.width / 2, hit.top + hit.height / 2)
              )
            };
          });
          assert.ok(geometry.height >= 24, 'Menu has usable height');
          assert.ok(
            geometry.left >= 0 &&
              geometry.right <= geometry.clientWidth &&
              geometry.top >= 0 &&
              geometry.bottom <= geometry.clientHeight,
            'Menu fits inside the webview'
          );
          assert.ok(
            anchor.top > geometry.clientHeight - anchor.bottom
              ? geometry.bottom <= anchor.top
              : geometry.top >= anchor.bottom,
            'Menu opens on the roomier side of the trigger in the webview'
          );
          assert.equal(
            geometry.reachable,
            true,
            'Menu options receive pointer input above the drawer'
          );
          const scroller = menu.locator('.fscroll');
          if (selector === '.compose-workflow .fpill') {
            assert.ok(
              await scroller.evaluate((node) => node.scrollHeight > node.clientHeight),
              'The 16 seeded workflows overflow the menu'
            );
          }
          await scroller.evaluate((node) => {
            node.scrollTop = node.scrollHeight;
          });
          const last = scroller.locator('button:visible, .mitem:visible').last();
          await last.scrollIntoViewIfNeeded();
          assert.equal(
            await last.evaluate((node) => {
              const box = node.getBoundingClientRect();
              return node.contains(
                document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
              );
            }),
            true,
            'Last choice remains reachable at the end of the list'
          );
          const artifacts = process.env['SQUADRON_RUN'];
          if (artifacts)
            await boot
              .panel()
              .locator('body')
              .screenshot({
                path: path.join(
                  artifacts,
                  selector.includes('model')
                    ? 'routine-model-menu.png'
                    : 'routine-workflow-menu.png'
                )
              });
          await menu.press('Escape');
        }
        await boot.panel().getByRole('button', { name: 'Local time', exact: true }).click();
        const hour = boot.panel().getByRole('textbox', { name: 'Hours (0–23)', exact: true });
        const minute = boot.panel().getByRole('textbox', { name: 'Minutes (0–59)', exact: true });
        const setTime = boot.panel().getByRole('button', { name: 'Set time', exact: true });
        await hour.press('Shift+Tab');
        assert.equal(await setTime.evaluate((node) => node === document.activeElement), true);
        await setTime.press('Tab');
        assert.equal(await hour.evaluate((node) => node === document.activeElement), true);
        await hour.press('Tab');
        assert.equal(await minute.evaluate((node) => node === document.activeElement), true);
        await minute.press('Tab');
        assert.equal(await setTime.evaluate((node) => node === document.activeElement), true);
        await setTime.press('Shift+Tab');
        assert.equal(await minute.evaluate((node) => node === document.activeElement), true);
        await minute.press('Escape');
        const timeTrigger = boot.panel().getByRole('button', { name: 'Local time', exact: true });
        assert.equal(await timeTrigger.evaluate((node) => node === document.activeElement), true);
        assert.equal(
          await boot.panel().getByRole('dialog', { name: 'Choose local time' }).count(),
          0
        );
        await timeTrigger.click();
        await hour.fill('0');
        await boot.panel().getByRole('textbox', { name: 'Minutes (0–59)', exact: true }).fill('0');
        await boot.panel().getByRole('button', { name: 'Set time', exact: true }).click();
        await boot
          .panel()
          .locator('.routine-actions button')
          .filter({ hasText: /^Save$/ })
          .click();
        await boot
          .panel()
          .locator('.routine-actions button')
          .filter({ hasText: /^✓ Saved$/ })
          .waitFor({ timeout: 15000 });
        const name = boot.panel().locator('.routine-name');
        assert.equal(await name.evaluate((node) => (node as HTMLInputElement).readOnly), true);
        assert.equal(
          await boot.panel().locator('.routine-input .ProseMirror').getAttribute('contenteditable'),
          'false'
        );
        const edit = boot.panel().locator('.routine-edit');
        const editGeometry = () =>
          edit.evaluate((node) => {
            const button = node.getBoundingClientRect();
            const form = node.closest('.routine-editor')!.getBoundingClientRect();
            return {
              left: button.left - form.left,
              top: button.top - form.top,
              width: button.width
            };
          });
        const editLabel = edit.filter({ hasText: /^Edit$/ });
        await editLabel.waitFor();
        const readingBox = await editGeometry();
        await editLabel.click();
        assert.deepEqual(await editGeometry(), readingBox, 'Edit keeps the action in place');
        await name.fill('Renamed recurring review');
        await boot.ctx.page.waitForTimeout(1200);
        assert.equal(Object.values((await saved())!.routines)[0]?.name, 'Recurring review smoke');
        assert.equal(await boot.panel().locator('[data-routine-run]').isDisabled(), true);
        await boot
          .panel()
          .locator('.routine-actions button')
          .filter({ hasText: /^Save$/ })
          .click();
        await edit.filter({ hasText: /^✓ Saved$/ }).waitFor();
        assert.deepEqual(await editGeometry(), readingBox, 'Saved keeps the action in place');
        await editLabel.waitFor();
        assert.equal(Object.values((await saved())!.routines)[0]?.name, 'Renamed recurring review');
        assert.equal(await kit.composerValue(), 'Unsent chat beside the recurring work');
        const geometry = await boot
          .panel()
          .locator('.routine-input')
          .evaluate((node) => {
            const editor = node.getBoundingClientRect();
            const shell = node.querySelector('.shell')!.getBoundingClientRect();
            const name = document.querySelector('.routine-name')!.getBoundingClientRect();
            const chat = document.getElementById('composer')!.getBoundingClientRect();
            const board = document.getElementById('board')!.getBoundingClientRect();
            const tools = node.querySelector('.compose-tools')!.getBoundingClientRect();
            return {
              editor: { left: editor.left, right: editor.right, width: editor.width },
              inset: { left: shell.left - name.left, right: shell.right - name.right },
              chat: { left: chat.left, width: chat.width },
              board: { right: board.right },
              tools: { width: tools.width }
            };
          });
        assert.ok(geometry.editor.width > 120 && geometry.chat.width > 120);
        assert.ok(geometry.editor.right <= geometry.board.right + 1);
        assert.ok(geometry.chat.left >= geometry.board.right - 1);
        assert.ok(geometry.tools.width > 80);
        assert.ok(
          Math.abs(geometry.inset.left) <= 1 && Math.abs(geometry.inset.right) <= 1,
          'The prompt shell aligns with both title input edges'
        );
        const controls = await boot
          .panel()
          .locator('.routine-row')
          .evaluate((node) => {
            const title = node.querySelector('.routine-title')!.getBoundingClientRect();
            const cadence = node.querySelector('.routine-meta')!.getBoundingClientRect();
            const status = node.querySelector('.routine-state')!.getBoundingClientRect();

            const buttons = [
              ...node.querySelectorAll('button[role="switch"], .routine-row-actions button')
            ];
            return buttons.map((button) => {
              const box = button.getBoundingClientRect();
              return {
                width: box.width,
                height: box.height,
                top: box.top,
                bottom: box.bottom,
                titleTop: title.top,
                titleBottom: title.bottom,
                cadenceTop: cadence.top,
                cadenceBottom: cadence.bottom,
                statusTop: status.top
              };
            });
          });
        assert.equal(controls.length, 3);
        for (const control of controls) {
          assert.ok(control.width >= 24 && control.height >= 24, 'Row actions have usable targets');
          assert.ok(
            control.top >= control.titleTop - 1 && control.bottom <= control.titleBottom + 1,
            'Switch and icons share the routine title row'
          );
          assert.ok(
            Math.abs(control.cadenceTop - control.statusTop) <= 1,
            'Cadence and status share the second row'
          );
          assert.ok(
            control.cadenceTop >= control.titleBottom,
            'Schedule metadata sits below the name and controls'
          );
        }
        assert.deepEqual(await kit.pids(), prior);
        const artifacts = process.env['SQUADRON_RUN'];
        if (artifacts)
          await boot
            .panel()
            .locator('#bottomdrawer')
            .screenshot({ path: path.join(artifacts, 'routines-drawer.png') });
        await boot.panel().locator('.routine-row [role=switch][aria-checked=false]').click();
        await boot.panel().locator('#bottomdrawer-close').click();
        await boot
          .panel()
          .locator('.routines-tab.needs-input .waiting-count')
          .filter({ hasText: /^1$/ })
          .waitFor({ timeout: 15000 });
        const colors = await boot
          .panel()
          .locator('.routines-tab .waiting-count')
          .evaluate((badge) => ({
            fill: getComputedStyle(badge).backgroundColor,
            label: getComputedStyle(badge.parentElement!).color
          }));
        assert.equal(colors.fill, colors.label);
        assert.deepEqual(await kit.pids(), prior);
      }
    );

    boot.step(
      'restores saved reminders across an IDE reload and becomes due without launching',
      async () => {
        const record = await saved();
        assert.ok(record);
        const definition = Object.values(record.routines)[0];
        assert.ok(definition);
        definition.schedule = { kind: 'interval', hours: 1 };
        definition.anchorAt = Date.now() - 3_600_000 + 20_000;
        definition.scheduleEpoch = crypto.randomUUID();
        definition.definitionRevision++;
        record.revision++;
        await writeJson(
          path.join(boot.homeDir(), '.squadron', 'routines', record.repoKey, 'state.json'),
          record
        );
        await boot
          .panel()
          .locator('.routines-tab[aria-busy="false"] .waiting-count[hidden]')
          .waitFor({ state: 'attached' });
        await Promise.all([
          boot.ctx.page.waitForEvent('load', { timeout: 45000 }),
          boot.ctx.page.keyboard.press('Control+Alt+Shift+F4')
        ]);
        await boot.ctx.page.waitForSelector('.monaco-workbench', { timeout: 45000 });
        await boot.openPanel();
        await boot
          .panel()
          .locator('.routines-tab[aria-busy="false"] .waiting-count[hidden]')
          .waitFor({ state: 'attached' });
        await boot
          .panel()
          .locator('.routines-tab.needs-input .waiting-count')
          .filter({ hasText: /^1$/ })
          .waitFor({ timeout: 30000 });
        assert.deepEqual(await kit.pids(), prior);
      }
    );

    boot.step(
      'keeps the due pill on the board and launches one fresh session only on its click',
      async () => {
        await boot.panel().locator('.routines-tab').focus();
        await boot.panel().locator('.routines-tab').press('ArrowUp');
        const pill = boot.panel().locator('#bottomhub-routines button');
        await pill.waitFor({ state: 'visible', timeout: 10000 });
        const box = await pill.boundingBox();
        const board = await boot.panel().locator('#board').boundingBox();
        assert.ok(box && board);
        assert.ok(box.x >= board.x && box.x + box.width <= board.x + board.width + 1);
        await pill.click();
        const pid = await kit.waitForNewPid(prior);
        await boot
          .panel()
          .locator(`#cards .card[data-pid="${pid}"].idle`)
          .waitFor({ timeout: 30000 });
        await boot.panel().locator('.routines-tab').click();
        await boot
          .panel()
          .locator('.routine-status')
          .filter({ hasText: /Awaiting completion/ })
          .waitFor({ timeout: 15000 });
        const record = await saved();
        assert.ok(record);
        const attempt = Object.values(record.attempts)[0];
        assert.ok(attempt?.receiver && attempt.child);
        run = attempt;
        assert.equal(run.phase, 'started');
        assert.equal(run.receiver?.pid, Number(pid));
        assert.equal(run.child?.startedAt, run.receiver?.osStartedAt);
        assert.equal(platform.paths.key(run.cwd), platform.paths.key(run.receiver.cwd));
        assert.ok(run.promptAdmittedAt);
        assert.equal(run.doneAt, undefined);
        await boot.panel().locator('#bottomdrawer-close').click();
      }
    );

    boot.step(
      'accepts the installed done command only from the associated native CLI ancestry',
      async () => {
        const shell = platform.commands.shell('native');
        const program = platform.launchers.verbPath(
          path.join(boot.homeDir(), '.squadron', 'bin'),
          'squadron-routine',
          shell
        );
        const command = platform.commands.render(
          program,
          ['done', '--run-id', run.runId],
          { program: 'quoted', args: 'word' },
          shell
        );
        const output = path.join(boot.homeDir(), 'routine-done-result.json');
        await kit.send(`squadron-native-tool ${JSON.stringify({ command, result: output })}`);
        const until = Date.now() + 20000;
        let evidence: { code: number; stdout: string; stderr: string } | undefined;
        while (Date.now() < until) {
          try {
            evidence = JSON.parse(await fs.readFile(output, 'utf8')) as typeof evidence;
            break;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
        assert.ok(evidence, 'The native tool never recorded its done result.');
        assert.equal(evidence.code, 0, evidence.stderr);
        assert.match(evidence.stdout, /completed/);
        await boot.panel().locator('.routines-tab').click();
        await boot
          .panel()
          .locator('.routine-status')
          .filter({ hasText: /Completed/ })
          .waitFor({ timeout: 15000 });
        const record = await saved();
        assert.equal(record?.attempts[run.runId]?.phase, 'done');
        assert.equal(record?.routines[run.routineId]?.activeRunId, undefined);
      }
    );

    boot.step(
      'keeps a saved Run pending without a red notice across native opening and a host poll',
      async () => {
        await boot.panel().locator('#bottomdrawer-close').click();
        await kit.signCodex('in');
        await kit.openDraft();
        await kit.pickDraftModel('Codex Test');
        const record = await saved();
        assert.ok(record);
        const definition = record.routines[run.routineId];
        assert.ok(definition);
        definition.task.targetChoice = {
          kind: 'explicit',
          target: { brand: 'codex', model: 'gpt-codex-test', effort: 'medium' }
        };
        definition.definitionRevision++;
        record.revision++;
        await writeJson(
          path.join(boot.homeDir(), '.squadron', 'routines', record.repoKey, 'state.json'),
          record
        );
        await boot.panel().locator('.routines-tab').click();
        // The Run request uses the revision loaded into the editor after the external write.
        await boot
          .panel()
          .locator('.routine-input .model[data-tip="Model for this routine"] .nm')
          .filter({ hasText: /^Codex Test$/ })
          .waitFor();
        const button = boot.panel().locator('[data-routine-run]');
        const hold = path.join(boot.homeDir(), '.codex', 'fake-resume-start.hold');
        await fs.writeFile(hold, '');
        const beforeStart = await kit.pids();
        try {
          await button.click();
          await boot
            .panel()
            .locator('.routine-status')
            .filter({ hasText: /^Starting/ })
            .waitFor({ timeout: 15000 });
          assert.equal(await boot.panel().locator('.routine-error').innerText(), '');
          await boot.ctx.page.waitForTimeout(3500);
          assert.match(await boot.panel().locator('.routine-status').innerText(), /^Starting/);
          assert.equal(await boot.panel().locator('.routine-error').innerText(), '');
          assert.equal(await button.isDisabled(), true);
          assert.deepEqual(
            await kit.pids(),
            beforeStart,
            'The held child is not yet an openable session'
          );
          await boot
            .panel()
            .locator('#bottomdrawer')
            .screenshot({
              path: path.join(process.env['SQUADRON_RUN'] ?? boot.homeDir(), 'routine-starting.png')
            });
        } finally {
          await fs.rm(hold, { force: true });
        }
        const pid = await kit.waitForNewPid(beforeStart);
        await boot
          .panel()
          .locator(`#cards .card[data-pid="${pid}"].idle`)
          .waitFor({ timeout: 30000 });
        await boot
          .panel()
          .locator('.routine-status')
          .filter({ hasText: /Awaiting completion/ })
          .waitFor({ timeout: 15000 });
        assert.equal(await boot.panel().locator('.routine-error').innerText(), '');
        await boot.panel().getByRole('button', { name: 'Open session', exact: true }).waitFor();
        const actions = boot.panel().locator('.routine-actions');
        const layout = await actions.evaluate((node) => ({
          width: node.clientWidth,
          tops: Array.from(node.querySelectorAll('button'), (item) => item.offsetTop)
        }));
        assert.equal(layout.tops.length, 4);
        if (layout.width >= 395) assert.equal(new Set(layout.tops).size, 1);
      }
    );
  },
  () => ({ 'squadron.orchestrators.enabled': true })
);
