/**
 * A peer's message arriving through the real verb, held to one line until it is
 * opened. The claims are layout and hit testing, which jsdom has neither of: one
 * line whatever the message opens with, a press landing on that line although
 * its body is inert, and the label working from the keyboard.
 */
import * as assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import * as platform from '../../core/platform';
import { writeJson } from '../helpers';
import { homeDir, homeVars, openPanel, panel, patchSettings, section, step } from './boot';
import * as kit from './kit';
import { procStart } from './process_start';

const execFile = promisify(childProcess.execFile);

/** A paragraph, and two openings that bring spacing of their own. None holds a
 *  word `fake-cli.ts` scripts a turn on. */
const MESSAGES = [
  'Tests pass and the lint is clean.\n\nReady for review when you are.',
  '```\nalpha\nbeta\ngamma\n```\n\nThat was the output.',
  '- first finding\n' + '- another finding\n'.repeat(60)
];

section('a peer message in the thread', () => {
  step('is one line until it is pressed', async () => {
    await patchSettings({ 'squadron.orchestrators.enabled': true });
    await openPanel();
    const before = await kit.pids();
    await kit.startFromDraft('peer line target');
    const pid = await kit.waitForNewPid(before);
    const twin = path.join(homeDir(), '.claude', 'sessions', `${pid}.json`);
    try {
      const sessionId = await kit.publishedSessionId(pid);
      const card = panel().locator(`#cards .card[data-pid="${pid}"].idle`);
      await card.waitFor({ timeout: 30_000 });
      // The real CLI writes this discovery twin; the pipe fixture does not.
      await writeJson(twin, {
        pid: Number(pid),
        sessionId,
        cwd: path.join(homeDir(), 'project'),
        procStart: await procStart(pid),
        kind: 'interactive',
        entrypoint: 'sdk-cli'
      });
      const settled = panel().locator('#thread .turn.user.peer:not(.sending):not(.queued)');
      // Opened at the end of the thread, where the reader was following it: a
      // later push must not take them past the words they opened.
      const staysPut = async (): Promise<void> => {
        const thread = panel().locator('#thread');
        const top = () => thread.evaluate((el) => el.scrollTop);
        assert.ok(
          await thread.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight > 40),
          'the opened message does not run past the end of the view'
        );
        const before = await top();
        await execFile(
          process.execPath,
          [
            platform.launchers.scriptPath(
              path.join(homeDir(), '.squadron', 'bin'),
              'squadron-rename'
            ),
            '--pid',
            pid,
            '--name',
            'renamed under it'
          ],
          {
            cwd: path.join(homeDir(), 'project'),
            env: { ...process.env, ...homeVars() },
            timeout: 30_000
          }
        );
        await panel()
          .locator('#thread [data-sender]', { hasText: 'renamed under it' })
          .first()
          .waitFor({ timeout: 30_000 });
        assert.equal(await top(), before);
      };
      for (const [i, text] of MESSAGES.entries()) {
        await execFile(
          process.execPath,
          [
            platform.launchers.scriptPath(
              path.join(homeDir(), '.squadron', 'bin'),
              'squadron-send'
            ),
            '--pid',
            pid,
            '--caller-session-id',
            sessionId,
            '--text',
            text
          ],
          {
            cwd: path.join(homeDir(), 'project'),
            env: { ...process.env, ...homeVars() },
            timeout: 30_000
          }
        );
        const turn = settled.nth(i);
        await turn.waitFor({ timeout: 30_000 });
        await card.waitFor({ timeout: 30_000 });
        const body = turn.locator('.body');
        const read = () =>
          body.evaluate((el) => {
            const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (node) =>
              node.parentElement?.closest('.copy')
                ? NodeFilter.FILTER_REJECT
                : NodeFilter.FILTER_ACCEPT
            );
            const first = document.createRange();
            first.selectNodeContents(words.nextNode() ?? el);
            const box = el.getBoundingClientRect();
            const text = first.getClientRects()[0];
            return {
              height: box.height,
              line: text?.height ?? 0,
              // How far the first line of words runs past the box, either way.
              cut: text ? Math.max(box.top - text.top, text.bottom - box.bottom) : Infinity
            };
          });

        const shut = await read();
        assert.ok(shut.height > 0, `message ${i} shows nothing`);
        assert.ok(shut.height < shut.line * 1.8, `message ${i} is ${shut.height}px tall when shut`);
        assert.ok(shut.cut <= 1, `message ${i}'s first line is cut by ${shut.cut}px`);

        const box = await body.boundingBox();
        assert.ok(box);
        await body.page().mouse.click(box.x + 40, box.y + box.height / 2);
        await turn.and(panel().locator('.open')).waitFor({ timeout: 5_000 });
        const open = await read();
        assert.ok(open.height > shut.height * 1.5, `message ${i} did not open`);

        if (i === MESSAGES.length - 1) await staysPut();

        await turn.locator('.quiet-toggle').press('Enter');
        await turn.and(panel().locator(':not(.open)')).waitFor({ timeout: 5_000 });
      }
    } finally {
      await kit.endCard(pid);
      await fs.rm(twin, { force: true });
    }
  });
});
