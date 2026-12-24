import * as assert from 'node:assert/strict';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeJson } from '../helpers';
import { homeDir, openPanel, panel, section, step } from './boot';
import * as kit from './kit';

section(
  'workflow launch and step disclosures',
  () => {
    step('records a chat launch and the full result of the agent’s step commands', async () => {
      const label = 'Transcript workflow';
      const prompt =
        'Review the test evidence and describe the outcome in a completion note.\r\n'.repeat(5) +
        'Final instruction: check the last assertion.';
      await writeJson(path.join(homeDir(), '.squadron', 'workflows', 'transcript-smoke.json'), {
        id: 'transcript-smoke',
        label,
        steps: [
          { id: 'check', label: 'Check evidence', prompt },
          { id: 'finish', label: 'Finish', prompt: 'Summarize the evidence.', needs: ['check'] }
        ]
      });

      await openPanel();
      const before = await kit.pids();
      await kit.startFromDraft('Ordinary chat before the workflow');
      const pid = await kit.waitForNewPid(before);
      await panel().locator(`#cards .card[data-pid="${pid}"].idle`).waitFor();
      const attachment = panel().locator('#wattach');
      await attachment.locator('.fpill').click();
      await attachment.locator('.mitem').filter({ hasText: label }).click();
      await kit.send('workflow-transcript-smoke-task');

      const thread = panel().locator('#thread');
      const launch = thread.locator('.turn.user details.workflow-chat-launch');
      await launch.waitFor();
      assert.match(
        (await launch.locator('summary').textContent()) ?? '',
        /Workflow started.*Transcript workflow/
      );
      assert.equal(
        await thread
          .locator('.turn.user .body')
          .filter({ hasText: 'workflow-transcript-smoke-task' })
          .count(),
        1
      );
      const steps = thread.locator('details.workflow-chat-step');
      const served = steps.filter({ hasText: 'Check evidence' });
      await steps.filter({ hasText: 'Step 2 of 2' }).waitFor();
      assert.equal(await steps.count(), 2, 'a forged or repeated result drew an extra step');
      assert.equal(await thread.locator('.tool.failed').count(), 1);
      const span = (row: Element): { left: number; right: number } => {
        const { left, right } = row.getBoundingClientRect();
        return { left, right };
      };
      assert.deepEqual(
        await launch.evaluate(span),
        await served.evaluate(span),
        'the launch and step rows do not share one width'
      );
      const summary = served.locator('summary');
      await summary.getByText('Done', { exact: true }).waitFor();
      assert.match((await summary.textContent()) ?? '', /Step 1 of 2.*Check evidence/);
      assert.equal(await served.locator('.workflow-chat-instruction').isVisible(), false);
      await summary.press('Enter');
      assert.equal(
        await served.locator('.workflow-chat-instruction').textContent(),
        prompt.replaceAll('\r\n', '\n')
      );
      assert.match((await served.textContent()) ?? '', /Checked the smoke fixture/);
      const geometry = await served.evaluate((row) => {
        const header = row.querySelector('summary')?.getBoundingClientRect();
        const instruction = row
          .querySelector('.workflow-chat-instruction')
          ?.getBoundingClientRect();
        if (!header || !instruction) return null;
        return {
          headerHeight: header.height,
          gap: instruction.top - header.bottom,
          headerWidth: header.width,
          instructionWidth: instruction.width
        };
      });
      assert.ok(geometry);
      assert.ok(geometry.headerHeight >= 24);
      assert.ok(geometry.gap >= 0, `the instruction overlaps the summary by ${-geometry.gap}px`);
      assert.ok(geometry.instructionWidth >= geometry.headerWidth * 0.9);
      await served.screenshot({
        path: path.join(
          process.env.SQUADRON_RUN ?? os.tmpdir(),
          'squadron-workflow-transcript-smoke.png'
        )
      });
    });
  },
  () => ({ 'squadron.orchestrators.enabled': true })
);
