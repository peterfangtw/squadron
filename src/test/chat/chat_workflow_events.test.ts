import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import { openThread, threadView } from '../harness';

it('shows a reader launch and expandable step receipts in transcript order', (t) => {
  const instructions = 'Run the workflow one step at a time.';
  const prompt = 'Read the task and check all acceptance criteria. '.repeat(8);
  const step = {
    kind: 'step',
    run: 'example#1',
    id: 'read',
    position: 1,
    total: 2,
    label: 'Read task',
    prompt
  } as const;
  const legacy =
    'Following the workflow "Legacy review" (legacy-review).\n\nReview the old change.';
  const exchanges: ExchangeView[] = [
    {
      role: 'user',
      text: legacy,
      blocks: [{ prose: legacy }]
    },
    {
      role: 'assistant',
      text: 'Earlier discussion',
      blocks: [
        {
          summary: 'Ran command',
          detail: 'squadron-step next',
          output: 'Step 1 of 2 · "Legacy task"\n\nRead the patch.'
        }
      ]
    },
    {
      role: 'user',
      text: 'the complete delivered message',
      blocks: [{ prose: 'the complete delivered message' }],
      workflowLaunch: { label: 'Read and review', subject: 'Fix the login test', instructions }
    },
    {
      role: 'assistant',
      text: 'I found the cause.',
      blocks: [
        { summary: 'Ran command', workflowSteps: [step] },
        { prose: 'I found the cause.' },
        {
          summary: 'Ran command',
          workflowSteps: [
            { kind: 'done', run: step.run, id: step.id, note: 'Traced the test.' },
            {
              kind: 'step',
              run: step.run,
              id: 'plan',
              position: 2,
              total: 2,
              label: 'Plan task',
              prompt: 'Plan the work.'
            }
          ]
        }
      ]
    }
  ];
  const { window } = openThread(t, threadView({ exchanges }));
  const users = window.document.querySelectorAll('#thread .turn.user');
  assert.match(users[0]?.textContent ?? '', /Following the workflow "Legacy review"/);
  assert.equal(users[0]?.querySelector('details'), null);
  const legacyTool = window.document.querySelector('#thread .tool');
  assert.match(legacyTool?.querySelector('.detail')?.textContent ?? '', /squadron-step next/);
  assert.match(legacyTool?.querySelector('.out')?.textContent ?? '', /Step 1 of 2.*Legacy task/);
  const user = users[1];
  assert.match(user?.querySelector('.who')?.textContent ?? '', /you/i);
  assert.match(user?.textContent ?? '', /Fix the login test/);
  const launch = user?.querySelector('details');
  assert.match(
    launch?.querySelector('summary')?.textContent ?? '',
    /Workflow started.*Read and review/
  );
  assert.equal(launch?.open, false);
  assert.match(launch?.textContent ?? '', /Run the workflow one step at a time/);

  const tool = window.document.querySelector<HTMLDetailsElement>('#thread .turn.assistant details');
  assert.match(tool?.querySelector('summary')?.textContent ?? '', /Step 1 of 2.*Read task.*Done/);
  assert.equal(tool?.open, false);
  assert.match(tool?.textContent ?? '', /Traced the test/);
  assert.ok(tool?.textContent?.includes(prompt.trim()));
  assert.match(tool?.nextElementSibling?.textContent ?? '', /I found the cause/);
  assert.match(
    tool?.parentElement?.querySelector('details:last-child')?.textContent ?? '',
    /Step 2 of 2.*Plan task.*In progress/
  );
});
