import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import type { TestContext } from 'node:test';
import * as harness from '../harness';

const scope = { repoKey: 'a'.repeat(64), launchCwd: '/repo' };
const id = '11111111-1111-4111-8111-111111111111';
const row: RoutineRowView = {
  id,
  definitionRevision: 1,
  name: 'Dependency review',
  enabled: true,
  schedule: { kind: 'daily', time: '09:00' },
  status: 'Due',
  occurrenceKey: 'epoch/day/2026-11-14',
  due: true
};
const routines: RoutineScopeView = {
  kind: 'ready',
  scope,
  repoRoot: '/repo',
  label: 'acme-web',
  revision: 1,
  rows: [row]
};

function viewing(t: TestContext, explicitModel = false): harness.Panel {
  const panel = harness.openPanel(t);
  panel.push({ ...harness.stateMessage([], { models: [harness.modelView()] }), routines });
  panel.window.document.querySelector<HTMLElement>('.routines-tab')?.click();
  const request = panel.posted.find((value) => value.type === 'openRoutine');
  assert.ok(request?.type === 'openRoutine');
  panel.push({
    type: 'routineLoaded',
    operationId: request.operationId,
    action: 'openRoutine',
    result: {
      kind: 'ok',
      id,
      definitionRevision: 1,
      draft: {
        name: row.name,
        enabled: true,
        schedule: row.schedule,
        task: {
          doc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Review dependencies' }] }
            ]
          },
          delivered: 'Review dependencies',
          targetChoice: explicitModel
            ? {
                kind: 'explicit',
                target: {
                  brand: 'claude',
                  model: 'claude-opus-5-5',
                  window: 1_000_000,
                  effort: 'medium'
                }
              }
            : { kind: 'default' },
          attachments: {},
          savedFromCwd: '/repo'
        }
      }
    }
  });
  return panel;
}

function editing(t: TestContext): harness.Panel {
  const panel = viewing(t);
  action(panel, 'Edit').click();
  return panel;
}

function action(panel: harness.Panel, label: string): HTMLButtonElement {
  const button = [
    ...panel.window.document.querySelectorAll<HTMLButtonElement>('.routine-actions button')
  ].find((button) => button.textContent === label);
  assert.ok(button, `${label} action is available`);
  return button;
}

function saveButton(panel: harness.Panel): HTMLButtonElement {
  const button = [
    ...panel.window.document.querySelectorAll<HTMLButtonElement>('.routine-actions button')
  ].find((button) => button.textContent === 'Save');
  assert.ok(button);
  return button;
}

it('keeps the Routines heading free of a beta badge across mode switches', (t) => {
  const panel = viewing(t);
  const doc = panel.window.document;
  const badge = (): HTMLElement | null => doc.querySelector('#bottomdrawer-head .tag');
  assert.equal(badge(), null);
  doc.querySelector<HTMLElement>('.warm-tab')!.click();
  assert.equal(badge(), null);
  doc.querySelector<HTMLElement>('.routines-tab')!.click();
  assert.equal(badge(), null);
});

it('offers running and editing a routine without a skip action', (t) => {
  const panel = viewing(t);
  const labels = [
    ...panel.window.document.querySelectorAll<HTMLButtonElement>('.routine-actions button')
  ]
    .filter((button) => !button.hidden)
    .map((button) => button.textContent);
  assert.deepEqual(labels, ['Run now', 'Edit']);
});

it('focuses the routine editor from blank input space without stealing control presses', (t) => {
  const panel = editing(t);
  const doc = panel.window.document;
  const editor = doc.querySelector<HTMLElement>('.routine-input .ProseMirror')!;
  const name = doc.querySelector<HTMLInputElement>('.routine-name')!;
  for (const selector of ['.shell', '.compose-editor', '.inputwrap', '.compose-footer']) {
    name.focus();
    const down = new panel.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    doc.querySelector(`.routine-input ${selector}`)!.dispatchEvent(down);
    assert.ok(doc.activeElement === editor, selector);
    assert.equal(down.defaultPrevented, true);
  }
  const down = new panel.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  doc.querySelector('.routine-input .compose-attach svg')!.dispatchEvent(down);
  assert.equal(down.defaultPrevented, false, 'A button glyph keeps its native press');
});

it('leaves blank routine input presses alone while viewing a saved task', (t) => {
  const panel = viewing(t);
  const doc = panel.window.document;
  const edit = action(panel, 'Edit');
  edit.focus();
  const down = new panel.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  doc.querySelector('.routine-input .shell')!.dispatchEvent(down);
  assert.ok(doc.activeElement === edit);
  assert.equal(down.defaultPrevented, false);
});

it('retries a refused Run without requiring an unrelated edit', (t) => {
  const panel = viewing(t);
  const run = panel.window.document.querySelector<HTMLButtonElement>('[data-routine-run]');
  assert.ok(run);
  run.click();
  const first = panel.posted.find((message) => message.type === 'runRoutine');
  assert.ok(first?.type === 'runRoutine');
  panel.push({
    type: 'routineActionResult',
    operationId: first.operationId,
    action: 'runRoutine',
    result: { kind: 'refused', reason: 'The saved file is unavailable.' }
  });
  assert.equal(action(panel, 'Edit').disabled, false);
  panel.push({ ...harness.stateMessage([]), routines });
  assert.match(
    panel.window.document.querySelector('.routine-error')?.textContent ?? '',
    /The saved file is unavailable/
  );
  run.click();
  assert.equal(panel.posted.filter((message) => message.type === 'runRoutine').length, 2);
});

it('opens the failed routine after a due-pill refusal so its reason is visible', (t) => {
  const panel = editing(t);
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer-close')?.click();
  panel.window.document.querySelector<HTMLElement>('#bottomhub-routines button')?.click();
  const run = panel.posted.find((message) => message.type === 'runRoutine');
  assert.ok(run?.type === 'runRoutine');
  panel.push({
    type: 'routineActionResult',
    operationId: run.operationId,
    action: 'runRoutine',
    result: { kind: 'invalid', reason: 'The configured default model is unavailable.' }
  });
  assert.equal(panel.window.document.querySelector<HTMLElement>('#bottomdrawer')?.hidden, false);
  assert.match(
    panel.window.document.querySelector('.routine-error')?.textContent ?? '',
    /default model is unavailable/
  );
});

it('opens saved routines read-only and saves edits only on Save', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const panel = viewing(t);
  const name = panel.window.document.querySelector<HTMLInputElement>('.routine-name');
  assert.ok(name);
  assert.equal(name.readOnly, true);
  assert.equal(
    panel.window.document
      .querySelector('.routine-input .ProseMirror')
      ?.getAttribute('contenteditable'),
    'false'
  );
  action(panel, 'Edit').click();
  assert.equal(name.readOnly, false);
  name.value = 'Updated review';
  name.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
  const prose = harness.proseOf(
    panel.window.document.querySelector('.routine-input .compose-editor')
  );
  prose.select(1);
  prose.type('Updated ');
  assert.equal(action(panel, 'Run now').disabled, true);
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer-close')?.click();
  assert.equal(
    panel.posted.some((message) => message.type === 'saveRoutine'),
    false
  );
  panel.window.document.querySelector<HTMLElement>('.routines-tab')?.click();
  assert.equal(
    panel.window.document.querySelector<HTMLInputElement>('.routine-name')?.value,
    'Updated review'
  );
  const control = saveButton(panel);
  control.click();
  assert.equal(action(panel, 'Saving…').disabled, true);
  const save = panel.posted.find((message) => message.type === 'saveRoutine');
  assert.ok(save?.type === 'saveRoutine');
  assert.equal(save.draft.name, 'Updated review');
  assert.equal(save.draft.task.delivered, 'Updated Review dependencies');
  panel.push({
    type: 'routineActionResult',
    operationId: save.operationId,
    action: 'saveRoutine',
    result: { kind: 'io', reason: 'Disk unavailable' }
  });
  assert.equal(
    panel.window.document.querySelector<HTMLInputElement>('.routine-name')?.readOnly,
    true
  );
  assert.ok(action(panel, '× Failed') === control);
  assert.equal(control.disabled, true);
  t.mock.timers.tick(1500);
  assert.equal(action(panel, 'Run now').disabled, true);
  assert.equal(
    panel.window.document.querySelector<HTMLButtonElement>('.routine-enable')?.disabled,
    true
  );
  assert.match(
    panel.window.document.querySelector('.routine-error')?.textContent ?? '',
    /Disk unavailable/
  );
  action(panel, 'Edit').click();
  saveButton(panel).click();
  const retry = panel.posted.filter((message) => message.type === 'saveRoutine').at(-1);
  assert.ok(retry?.type === 'saveRoutine');
  assert.equal(retry.draft.name, 'Updated review');
  panel.push({
    type: 'routineActionResult',
    operationId: retry.operationId,
    action: 'saveRoutine',
    result: { kind: 'ok', id, definitionRevision: 2 }
  });
  assert.equal(
    panel.window.document.querySelector<HTMLInputElement>('.routine-name')?.readOnly,
    true
  );
  assert.ok(action(panel, '✓ Saved') === control);
  t.mock.timers.tick(1499);
  panel.push({ ...harness.stateMessage([]), routines });
  assert.equal(action(panel, '✓ Saved').disabled, true);
  t.mock.timers.tick(1);
  assert.equal(action(panel, 'Edit').disabled, false);
});

it('locks model and effort together until Edit and again after Save', (t) => {
  const panel = viewing(t, true);
  const model = panel.window.document.querySelector<HTMLButtonElement>(
    '.routine-input button.model'
  );
  const effort = panel.window.document.querySelector<HTMLButtonElement>(
    '.routine-input button.effort'
  );
  assert.ok(model && effort);
  assert.equal(model.disabled, true);
  assert.equal(effort.disabled, true);
  action(panel, 'Edit').click();
  assert.equal(model.disabled, false);
  assert.equal(effort.disabled, false);
  const name = panel.window.document.querySelector<HTMLInputElement>('.routine-name');
  assert.ok(name);
  name.value = 'Updated review';
  name.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
  saveButton(panel).click();
  const save = panel.posted.find((message) => message.type === 'saveRoutine');
  assert.ok(save?.type === 'saveRoutine');
  panel.push({
    type: 'routineActionResult',
    operationId: save.operationId,
    action: 'saveRoutine',
    result: { kind: 'ok', id, definitionRevision: 2 }
  });
  assert.equal(model.disabled, true);
  assert.equal(effort.disabled, true);
});

it('shows the inherited model effort and saves a complete target when effort changes', (t) => {
  const panel = editing(t);
  const effort = panel.window.document.querySelector<HTMLButtonElement>('.routine-input .effort');
  assert.ok(effort);
  assert.equal(effort.parentElement?.hidden, false);
  assert.match(effort.textContent ?? '', /medium/);
  effort.click();
  const low = [
    ...panel.window.document.querySelectorAll<HTMLElement>('.fmenu:not([hidden]) .mitem')
  ].find((item) => item.textContent === 'low');
  assert.ok(low);
  low.click();
  saveButton(panel).click();
  const saved = panel.posted.find((message) => message.type === 'saveRoutine');
  assert.ok(saved?.type === 'saveRoutine');
  assert.deepEqual(saved.draft.task.targetChoice, {
    kind: 'explicit',
    target: { brand: 'claude', model: 'claude-opus-5-5', window: 1_000_000, effort: 'low' }
  });
});

it('dismisses an open workflow picker when its routine scope becomes unavailable', (t) => {
  const panel = editing(t);
  panel.push({
    ...harness.stateMessage([], { workflows: [harness.workflowView()] }),
    routines
  });
  panel.window.document
    .querySelector<HTMLElement>('.routine-input .compose-workflow .fpill')
    ?.click();
  assert.ok(panel.window.document.querySelector('.fmenu:not([hidden]) .mitem'));
  panel.push({
    ...harness.stateMessage([]),
    routines: { kind: 'unavailable', reason: 'Open a repository to use routines.' }
  });
  assert.equal(panel.window.document.querySelector('.fmenu:not([hidden])'), null);
});

it('starts New in edit mode and never auto-saves typing after the old debounce', (t) => {
  const panel = viewing(t);
  const timers: (() => void)[] = [];
  panel.window.setTimeout = ((callback: () => void) => {
    timers.push(callback);
    return 1;
  }) as typeof panel.window.setTimeout;
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer .wsnew')?.click();
  const name = panel.window.document.querySelector<HTMLInputElement>('.routine-name');
  assert.ok(name);
  assert.equal(name.readOnly, false);
  name.value = 'New routine';
  name.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
  for (const callback of timers) callback();
  assert.equal(
    panel.posted.some((message) => message.type === 'saveRoutine'),
    false
  );
  assert.equal(action(panel, 'Run now').hidden, true, 'An unsaved draft offers no run');
  saveButton(panel).click();
  assert.equal(panel.posted.filter((message) => message.type === 'saveRoutine').length, 1);
});

it('keeps a new unsaved draft reachable after switching routines', (t) => {
  const panel = viewing(t);
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer .wsnew')?.click();
  const name = panel.window.document.querySelector<HTMLInputElement>('.routine-name');
  assert.ok(name);
  name.value = 'Unfinished review';
  name.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
  panel.window.document.querySelector<HTMLElement>(`[data-routine-id="${id}"]`)?.click();
  const draft = [...panel.window.document.querySelectorAll<HTMLElement>('.routine-select')].find(
    (button) => button.textContent?.includes('Unfinished review')
  );
  assert.ok(draft, 'The unsaved draft remains in the list');
  draft.click();
  assert.equal(
    panel.window.document.querySelector<HTMLInputElement>('.routine-name')?.value,
    'Unfinished review'
  );
  assert.equal(
    panel.posted.some((message) => message.type === 'saveRoutine'),
    false
  );
});

it('keeps edits made during a save unsaved until another explicit Save', (t) => {
  const panel = editing(t);
  const prose = harness.proseOf(
    panel.window.document.querySelector('.routine-input .compose-editor')
  );
  prose.select(1);
  prose.type('First ');
  saveButton(panel).click();
  const first = panel.posted.find((message) => message.type === 'saveRoutine');
  assert.ok(first?.type === 'saveRoutine');
  prose.type('Later ');
  panel.push({
    type: 'routineActionResult',
    operationId: first.operationId,
    action: 'saveRoutine',
    result: { kind: 'ok', id, definitionRevision: 2 }
  });
  assert.equal(panel.posted.filter((message) => message.type === 'saveRoutine').length, 1);
  assert.equal(
    panel.window.document.querySelector<HTMLInputElement>('.routine-name')?.readOnly,
    false
  );
  saveButton(panel).click();
  const second = panel.posted.filter((message) => message.type === 'saveRoutine').at(-1);
  assert.ok(second?.type === 'saveRoutine');
  assert.equal(second.expectedDefinitionRevision, 2);
  assert.match(second.draft.task.delivered, /Later/);
});

it('routes a late file reply back to the closed routine and restores it on reopening', (t) => {
  const panel = editing(t);
  panel.window.document.querySelector<HTMLElement>('.routine-input .compose-attach')?.click();
  const request = panel.posted.find((message) => message.type === 'pickFiles');
  assert.ok(request?.type === 'pickFiles');
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer-close')?.click();
  panel.push({ type: 'pickedFiles', operationId: request.operationId, paths: ['/repo/notes.txt'] });
  panel.window.document.querySelector<HTMLElement>('.routines-tab')?.click();
  const prose = harness.proseOf(
    panel.window.document.querySelector('.routine-input .compose-editor')
  );
  assert.match(prose.value(), /\/repo\/notes\.txt/);
  saveButton(panel).click();
  const save = panel.posted.filter((message) => message.type === 'saveRoutine').at(-1);
  assert.ok(save?.type === 'saveRoutine');
  assert.match(save.draft.task.delivered, /\/repo\/notes\.txt/);
});

it('opens the repository routines after Workflows and posts an explicit saved run', (t) => {
  const panel = harness.openPanel(t);
  panel.push({ ...harness.stateMessage([], { workflows: [harness.workflowView()] }), routines });
  const words = [
    ...panel.window.document.querySelectorAll<HTMLElement>('#bottomhub [data-drawer-mode]')
  ];
  assert.equal(
    words[words.findIndex((word) => word.dataset.drawerMode === 'workflows') + 1]?.dataset
      .drawerMode,
    'routines'
  );
  panel.window.document.querySelector<HTMLElement>('[data-drawer-mode="routines"]')?.click();
  assert.match(
    panel.window.document.querySelector('#bottomdrawer')?.textContent ?? '',
    /Dependency review/
  );
  const opened = panel.posted.find((value) => value.type === 'openRoutine');
  assert.ok(opened?.type === 'openRoutine');
  panel.push({
    type: 'routineLoaded',
    operationId: opened.operationId,
    action: 'openRoutine',
    result: {
      kind: 'ok',
      id,
      definitionRevision: 1,
      draft: {
        name: row.name,
        enabled: true,
        schedule: row.schedule,
        task: {
          doc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Review dependencies' }] }
            ]
          },
          delivered: 'Review dependencies',
          targetChoice: { kind: 'default' },
          attachments: {},
          savedFromCwd: '/repo'
        }
      }
    }
  });
  const button = panel.window.document.querySelector<HTMLButtonElement>('[data-routine-run]');
  assert.ok(button);
  button.click();
  const message = panel.posted.find((value) => value.type === 'runRoutine');
  assert.ok(message?.type === 'runRoutine');
  assert.equal(message.id, id);
  assert.equal(message.expectedDefinitionRevision, 1);
  assert.equal(message.occurrenceKey, row.occurrenceKey);
  assert.deepEqual(message.scope, scope);
});

it('keeps routine editing independent of chat and preserves a missing workflow for repair', (t) => {
  const panel = harness.openThread(t, harness.threadView());
  harness.importComposer(panel, 'Unsent chat message');
  panel.push({
    ...harness.stateMessage([harness.groupView({ sessions: [harness.cardView()] })]),
    routines
  });
  panel.window.document.querySelector<HTMLElement>('[data-drawer-mode="routines"]')?.click();
  panel.window.document.querySelector<HTMLElement>('[data-routine-id]')?.click();
  const request = [...panel.posted].reverse().find((value) => value.type === 'openRoutine');
  assert.ok(request?.type === 'openRoutine');
  panel.push({
    type: 'routineLoaded',
    operationId: request.operationId,
    action: 'openRoutine',
    result: {
      kind: 'ok',
      id,
      definitionRevision: 1,
      draft: {
        name: row.name,
        enabled: true,
        schedule: row.schedule,
        task: {
          doc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Review dependencies' }] }
            ]
          },
          delivered: 'Review dependencies',
          workflowId: 'unavailable',
          targetChoice: { kind: 'default' },
          attachments: {},
          savedFromCwd: '/repo'
        }
      }
    }
  });
  assert.equal(panel.window.document.querySelectorAll('.compose-editor').length, 2);
  assert.match(
    panel.window.document.querySelector('.routine-editor')?.textContent ?? '',
    /Unavailable workflow/
  );
  assert.equal(harness.composerValue(panel), 'Unsent chat message');
  panel.window.document.querySelector<HTMLElement>('#bottomdrawer-close')?.click();
  assert.equal(harness.composerValue(panel), 'Unsent chat message');
});

it('pauses and enables a routine through an accessible switch, holding it while saving', (t) => {
  const panel = viewing(t);
  const toggle = () =>
    panel.window.document.querySelector<HTMLButtonElement>('.routine-row [role="switch"]');
  assert.ok(toggle(), 'Enable is presented as a switch');
  assert.equal(toggle()!.getAttribute('aria-checked'), 'true');
  toggle()!.click();
  const pause = panel.posted.find((message) => message.type === 'setRoutineEnabled');
  assert.ok(pause?.type === 'setRoutineEnabled');
  assert.equal(pause.enabled, false);
  assert.deepEqual(pause.scope, scope);
  assert.equal(toggle()!.getAttribute('aria-checked'), 'false');
  assert.equal(toggle()!.disabled, true);
  toggle()!.click();
  assert.equal(panel.posted.filter((message) => message.type === 'setRoutineEnabled').length, 1);
  panel.push({
    type: 'routineActionResult',
    operationId: pause.operationId,
    action: 'setRoutineEnabled',
    result: { kind: 'ok', id, definitionRevision: 2 }
  });
  assert.equal(toggle()!.disabled, false);
  toggle()!.click();
  const enable = panel.posted.filter((message) => message.type === 'setRoutineEnabled').at(-1);
  assert.ok(enable?.type === 'setRoutineEnabled');
  assert.equal(enable.enabled, true);
  assert.equal(enable.expectedDefinitionRevision, 2);
});

it('keeps the routine enable switch locked while editing a saved task', (t) => {
  const panel = editing(t);
  const toggle = panel.window.document.querySelector<HTMLButtonElement>(
    '.routine-row [role="switch"]'
  );
  assert.ok(toggle);
  assert.equal(toggle.disabled, true);
  toggle.click();
  assert.equal(
    panel.posted.some((message) => message.type === 'setRoutineEnabled'),
    false
  );
});

it('duplicates from the row icon and requires a separate confirmation before deleting', (t) => {
  const panel = viewing(t);
  const control = (label: string) => {
    const button = panel.window.document.querySelector<HTMLButtonElement>(
      `.routine-row button[aria-label="${label} ${row.name}"]`
    );
    assert.ok(button);
    assert.ok(button.querySelector('svg'), `${label} uses the shared icon`);
    return button;
  };
  control('Duplicate').click();
  const duplicate = panel.posted.find((message) => message.type === 'duplicateRoutine');
  assert.ok(duplicate?.type === 'duplicateRoutine');
  assert.equal(duplicate.id, id);
  control('Delete').click();
  assert.equal(
    panel.posted.some((message) => message.type === 'deleteRoutine'),
    false
  );
  const confirm = () =>
    panel.window.document.querySelector<HTMLButtonElement>('.routine-delete button');
  assert.ok(confirm());
  const cancel = panel.window.document.querySelector<HTMLButtonElement>(
    '.routine-delete button:last-child'
  );
  assert.ok(cancel);
  cancel.click();
  assert.equal(confirm(), null);
  control('Delete').click();
  confirm()!.click();
  const deletion = panel.posted.find((message) => message.type === 'deleteRoutine');
  assert.ok(deletion?.type === 'deleteRoutine');
  assert.equal(deletion.id, id);
  assert.equal(deletion.expectedDefinitionRevision, 1);
  assert.deepEqual(deletion.scope, scope);
});

it('deletes an unsaved draft after confirmation without posting to the host', (t) => {
  const panel = viewing(t);
  const doc = panel.window.document;
  doc.querySelector<HTMLElement>('#bottomdrawer .wsnew')?.click();
  const remove = () =>
    doc.querySelector<HTMLButtonElement>('.routine-row button[aria-label="Delete New routine"]');
  assert.ok(remove()?.querySelector('svg'), 'The draft row offers the shared delete icon');
  remove()!.click();
  const confirm = doc.querySelector<HTMLButtonElement>('.routine-delete button');
  assert.ok(confirm);
  confirm.click();
  const titles = [...doc.querySelectorAll('.routine-title')].map((title) => title.textContent);
  assert.equal(titles.includes('New routine'), false, 'The draft is gone from the list');
  assert.equal(doc.querySelector<HTMLInputElement>('.routine-name')?.value, row.name);
  assert.equal(
    panel.posted.some((message) => message.type === 'deleteRoutine'),
    false
  );
});

it('highlights only due routines and clears the badge when nothing is due', (t) => {
  const panel = harness.openPanel(t);
  const stopped: RoutineRowView = { ...row, status: 'Needs attention', due: false };
  const push = (rows: RoutineRowView[]): void => {
    panel.push({ ...harness.stateMessage([]), routines: { ...routines, rows } });
  };
  push([stopped]);
  const badge = panel.window.document.querySelector<HTMLElement>('.routines-tab .waiting-count');
  assert.ok(badge);
  assert.equal(badge.hidden, true);
  const other = { ...row, id: '22222222-2222-4222-8222-222222222222' };
  push([stopped, other]);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, '1');
  push([{ ...stopped, due: true }, other]);
  assert.equal(badge.textContent, '2');
  assert.ok(badge.closest('.routines-tab.needs-input'));
  push([]);
  assert.equal(badge.closest('.needs-input'), null);
  assert.equal(badge.hidden, true);
});

it('offers workflows in a routine task and saves the reference', (t) => {
  const panel = editing(t);
  panel.push({
    ...harness.stateMessage([], {
      workflows: [harness.workflowView({ id: 'do-stuff', label: 'Do Stuff' })]
    }),
    routines
  });
  const box = panel.window.document.querySelector<HTMLElement>('.routine-input .compose-editor');
  harness.typeProse(panel, box, '@workflow:');
  const row = panel.window.document.querySelector<HTMLElement>('#mentionmenu:not([hidden]) .mnrow');
  assert.match(row?.textContent ?? '', /Do Stuff/);
  row?.click();
  assert.equal(
    harness.proseOf(box).value().trim(),
    'the "Do Stuff" workflow (--workflow-id do-stuff)'
  );
});
