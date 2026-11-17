import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import * as harness from '../harness';

it('edits cadence, weekday and exact local time through themed controls before saving', (t) => {
  const panel = harness.openPanel(t);
  const scope = { repoKey: 'a'.repeat(64), launchCwd: '/repo' };
  panel.push({
    ...harness.stateMessage([]),
    routines: { kind: 'ready', scope, repoRoot: '/repo', label: 'acme-web', revision: 1, rows: [] }
  });
  const doc = panel.window.document;
  doc.querySelector<HTMLElement>('.routines-tab')!.click();
  doc.querySelector<HTMLElement>('#bottomdrawer .wsnew')!.click();
  const pick = (label: string, choice: string): void => {
    doc.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    const option = [...doc.querySelectorAll<HTMLElement>('.fmenu:not([hidden]) .mitem')].find(
      (item) => item.textContent === choice
    );
    assert.ok(option, choice);
    option.click();
  };
  pick('Cadence', 'Weekly');
  pick('Weekday', 'Friday');
  const time = doc.querySelector<HTMLButtonElement>('button[aria-label="Local time"]')!;
  time.click();
  const cancelled = doc.querySelector<HTMLInputElement>('input[aria-label="Hours (0–23)"]')!;
  cancelled.dispatchEvent(
    new panel.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
  );
  assert.ok(doc.activeElement === cancelled, 'Time fields keep arrow keys');
  cancelled.value = '17';
  cancelled.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
  cancelled.blur();
  cancelled.dispatchEvent(
    new panel.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  );
  assert.ok(doc.activeElement === time, 'Escape returns focus to the time trigger');
  assert.match(
    time.textContent ?? '',
    /^09:00/,
    'Closing the picker leaves the saved time unchanged'
  );
  time.click();
  for (const [label, value] of [
    ['Hours (0–23)', '23'],
    ['Minutes (0–59)', '47']
  ]) {
    const field = doc.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    field.focus();
    field.value = value!;
    field.dispatchEvent(new panel.window.Event('input', { bubbles: true }));
    field.blur();
  }
  const apply = [...doc.querySelectorAll<HTMLButtonElement>('.time-picker-menu button')].find(
    (button) => button.textContent === 'Set time'
  );
  assert.ok(apply);
  apply.click();
  const save = [...doc.querySelectorAll<HTMLButtonElement>('.routine-actions button')].find(
    (button) => button.textContent === 'Save'
  );
  save!.click();
  const request = panel.posted.find((message) => message.type === 'saveRoutine');
  assert.ok(request?.type === 'saveRoutine');
  assert.deepEqual(request.draft.schedule, { kind: 'weekly', weekday: 5, time: '23:47' });
  panel.push({
    type: 'routineActionResult',
    operationId: request.operationId,
    action: 'saveRoutine',
    result: { kind: 'ok', id: request.id, definitionRevision: 1 }
  });
  for (const label of ['Cadence', 'Weekday', 'Local time']) {
    assert.equal(
      doc.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.disabled,
      true,
      `${label} locks after Save`
    );
  }
});
