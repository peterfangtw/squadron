import * as dom from './dom';
import * as icons from '../ui/icons';
import * as kit from './kit';
import * as state from './state';
import * as editor from './routine_editor';
import * as input from './compose_input';
import * as markup from '../ui/compose_input_markup';
import * as compose from '../ui/compose_doc';
import * as prose from './prose';
import * as bottomDrawer from './bottom_drawer';
import * as numInput from './num_input';
import * as timePicker from './time_picker';
import type * as types from '../core/routines/types';

let selected: string | undefined;
let confirming: string | undefined;
let mounted:
  | {
      buffer: editor.Buffer;
      root: HTMLElement;
      input: input.ComposeInput;
      choices: ReturnType<typeof input.choiceControls>;
      name: HTMLInputElement;
      cadence: kit.DropdownTrigger;
      time: timePicker.TimePicker;
      weekday: kit.DropdownTrigger;
      hours: HTMLInputElement;
      status: HTMLElement;
      feedback?: number;
      history: HTMLElement;
      error: HTMLElement;
      edit: HTMLButtonElement;

      run: HTMLButtonElement;
      association: HTMLElement;
    }
  | undefined;
let active = false;

editor.onChange((save) => {
  if (!active) return;
  if (save && mounted?.buffer === save.buffer) {
    const held = mounted;
    window.clearTimeout(held.feedback);
    held.edit.textContent = save.success ? '✓ Saved' : '× Failed';
    held.edit.dataset.result = save.success ? 'saved' : 'failed';
    held.feedback = window.setTimeout(() => {
      held.feedback = undefined;
      delete held.edit.dataset.result;
      paintEdit(held.edit, held.buffer);
    }, 1500);
  }
  paint();
});
editor.onRunFailure((id) => {
  if (active && selected === id) return;
  if (selected !== id) closeEditor();
  selected = id;
  bottomDrawer.open('routines');
});

export function scope(): Extract<RoutineScopeView, { kind: 'ready' }> | undefined {
  const value = state.ui.state.routines;
  return value?.kind === 'ready' ? value : undefined;
}

export function bar(): { count: number; tip: string } {
  const count = scope()?.rows.filter((row) => row.due).length ?? 0;
  return {
    count,
    tip: count
      ? `${count} routines due. Arrow Up to browse; click to configure.`
      : 'Recurring tasks for this project'
  };
}

export function repaint(shown: boolean): void {
  active = shown;
  if (shown) paint();
  else closeEditor();
}

export function closed(): void {
  active = false;
  closeEditor();
}

function closeEditor(): void {
  if (!mounted) return;
  stash();
  if (kit.heldOpen(mounted.root)) kit.closeMenu();
  window.clearTimeout(mounted.feedback);
  mounted.choices.dispose();
  mounted.input.dispose();
  mounted = undefined;
}

function stash(): void {
  if (!mounted) return;
  const snapshot = mounted.input.snapshot();
  mounted.buffer.draft.task = {
    ...mounted.buffer.draft.task,
    doc: snapshot.doc,
    delivered: snapshot.delivered,
    attachments: { ...mounted.buffer.draft.task.attachments, ...snapshot.attachments }
  };
}

function rowBy(id: string): RoutineRowView | undefined {
  return scope()?.rows.find((row) => row.id === id);
}

export function paint(): void {
  active = true;
  const body = dom.$('bottomdrawer-body');
  const list = dom.q(body, '.bdlist');
  const detail = dom.q(body, '.bddetail');
  const view = scope();
  if (!view) {
    closeEditor();
    list.replaceChildren(
      dom.el(
        'div',
        'empty',
        state.ui.state.routines?.kind === 'unavailable'
          ? state.ui.state.routines.reason
          : 'Loading routines…'
      )
    );
    detail.replaceChildren();
    return;
  }
  if (mounted && mounted.buffer.scope.repoKey !== view.scope.repoKey) {
    closeEditor();
    selected = undefined;
  }
  if (selected === undefined && view.rows[0]) selected = view.rows[0].id;
  kit.morph(list, [
    ...view.rows.map((row) => routineRow(row, view.scope)),
    ...editor.unsaved(view.scope).map(draftRow),
    newRow(view.scope)
  ]);
  const savedRow = selected === undefined ? undefined : rowBy(selected);
  const buffer = savedRow
    ? editor.load(view.scope, savedRow)
    : selected
      ? editor.get(selected)
      : undefined;
  if (!buffer) {
    closeEditor();
    detail.replaceChildren(
      dom.el('div', 'empty', 'Save a task and cadence. Every run starts only when you click Run.')
    );
    return;
  }
  if (!mounted || mounted.buffer !== buffer || !mounted.root.isConnected) {
    closeEditor();
    if (buffer.loading) {
      detail.replaceChildren(
        dom.el('div', 'empty', buffer.runError ?? buffer.error ?? 'Loading task…')
      );
      return;
    }
    mount(detail, buffer);
  }
  if (!mounted) return;
  const held = mounted;
  const draft = buffer.draft;
  const reading = buffer.mode !== 'editing';
  held.name.readOnly = reading;
  held.input.editor.update({ readOnly: reading });
  for (const control of [held.cadence.button, held.weekday.button, held.hours])
    control.disabled = reading;
  held.time.update(draft.schedule.kind === 'interval' ? '09:00' : draft.schedule.time, reading);
  (dom.q(held.root, '.compose-attach') as HTMLButtonElement).disabled = reading;
  paintEdit(held.edit, buffer);

  dom
    .q(held.root, '.compose-editor')
    .classList.toggle('empty', compose.showComposeHint(draft.task.doc));
  if (document.activeElement !== held.name) held.name.value = draft.name;
  held.cadence.label.textContent =
    cadenceChoices.find(([value]) => value === draft.schedule.kind)?.[1] ?? 'Daily';
  held.time.wrap.hidden = draft.schedule.kind === 'interval';
  held.hours.hidden = draft.schedule.kind !== 'interval';
  held.weekday.wrap.hidden = draft.schedule.kind !== 'weekly';
  if (draft.schedule.kind === 'interval') {
    if (document.activeElement !== held.hours) {
      held.hours.value = String(draft.schedule.hours);
      held.hours.dataset.value = String(draft.schedule.hours);
    }
  } else {
    if (draft.schedule.kind === 'weekly')
      held.weekday.label.textContent = weekdays[draft.schedule.weekday - 1] ?? 'Monday';
  }
  const liveDoc = held.input.editor.snapshot() as compose.ComposeDoc;
  if (!compose.sameDoc(liveDoc, draft.task.doc))
    held.input.editor.restore(draft.task.doc, { history: 'fresh' });
  input.workflowSlot(
    dom.q(held.root, '.compose-workflow'),
    state.ui.state.workflows ?? [],
    draft.task.workflowId,
    (workflowId) => {
      editor.edit(buffer, (value) => {
        value.task.workflowId = workflowId;
      });
      paint();
    }
  );
  for (const control of held.root.querySelectorAll<HTMLButtonElement>('.compose-workflow button'))
    control.disabled = reading;
  held.choices.render();
  held.status.replaceChildren();
  if (savedRow) {
    held.status.append(
      dom.el('strong', savedRow.status === 'Running' ? 'running' : null, savedRow.status)
    );
    if (savedRow.nextDueAt !== undefined) {
      const due = new Date(savedRow.nextDueAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      });
      held.status.append(` · Next due ${due}`);
    }
  } else held.status.textContent = 'New routine · Paused until enabled';
  held.error.replaceChildren();
  if (buffer.error || buffer.runError || savedRow?.reason)
    held.error.append(
      dom.el('span', null, buffer.error ?? buffer.runError ?? savedRow?.reason ?? '')
    );
  if (buffer.conflict) {
    held.error.append(
      button('Reload saved', () => {
        editor.resolveConflict(buffer, false);
        paint();
      }),
      button('Save my edits', () => editor.resolveConflict(buffer, true))
    );
  }
  const missingWorkflow =
    draft.task.workflowId !== undefined &&
    !state.ui.state.workflows?.some((workflow) => workflow.id === draft.task.workflowId);
  held.run.disabled =
    buffer.mode !== 'reading' ||
    !!buffer.saving ||
    !savedRow ||
    buffer.revision !== savedRow.definitionRevision ||
    !!savedRow.runId ||
    !!buffer.running ||
    !!buffer.conflict ||
    missingWorkflow ||
    !draft.name.trim() ||
    (compose.blank(draft.task.doc) && !draft.task.workflowId);
  held.run.hidden = !savedRow;
  held.run.textContent = buffer.running
    ? 'Starting…'
    : savedRow?.status === 'Needs attention'
      ? 'Retry'
      : 'Run now';
  held.history.replaceChildren();
  held.association.replaceChildren();
  if (savedRow?.runId) {
    if (savedRow.sessionAction === 'openLocal')
      held.association.append(
        button('Open session', () => postSession('openRoutineSession', savedRow))
      );
    else if (savedRow.sessionAction === 'switchWindow')
      held.history.append(
        dom.el(
          'p',
          null,
          `Open its IDE window · ${savedRow.windowLabel ?? savedRow.location ?? ''}`
        )
      );
    held.association.append(button('Recheck', () => postSession('recheckRoutine', savedRow)));
  }
  if (savedRow?.lastRun)
    held.history.append(
      dom.el(
        'p',
        'routine-last',
        `Previous run ${new Date(savedRow.lastRun.at).toLocaleString()} · ${savedRow.lastRun.done ? 'Completed' : 'Not completed'}${savedRow.lastRun.note ? ` · ${savedRow.lastRun.note}` : ''}`
      )
    );
}

function routineRow(row: RoutineRowView, token: RoutineScopeToken): HTMLElement {
  const buffered = editor.get(row.id);
  const on =
    buffered?.pendingEnabled ??
    (buffered && !buffered.loading ? buffered.draft.enabled : row.enabled);
  const root = dom.el(
    'div',
    `routine-row wsrow${row.id === selected ? ' sel' : ''}${on ? '' : ' paused'}`
  );
  root.dataset.key = row.id;
  const choose = button('', () => {
    closeEditor();
    selected = row.id;
    confirming = undefined;
    paint();
  });
  choose.dataset.routineId = row.id;
  choose.className = 'routine-select';
  choose.setAttribute('aria-pressed', String(row.id === selected));
  const summary = dom.el('span', 'routine-summary');
  summary.append(
    dom.el('span', 'routine-meta', cadenceLabel(row.schedule)),
    dom.el('span', 'routine-state', row.status)
  );
  choose.append(dom.el('span', 'routine-title', row.name), summary);
  const enabled = kit.switchRow(
    `Enable ${row.name}`,
    undefined,
    on,
    (next) => {
      const current = rowBy(row.id);
      if (current) editor.setEnabled(editor.load(token, current), next);
    },
    undefined,
    'switch'
  ) as HTMLButtonElement;
  enabled.classList.add('routine-enable');
  enabled.setAttribute('aria-label', `Enable ${row.name}`);
  enabled.disabled =
    !!buffered?.conflict || (!!buffered && buffered.mode !== 'reading') || !!buffered?.saving;
  enabled.dataset.tip = on ? 'Enabled — click to pause' : 'Paused — click to enable';
  const duplicate = kit.iconButton(icons.icon('copy', 13), `Duplicate ${row.name}`, () => {
    const current = rowBy(row.id);
    if (current) editor.simple(editor.load(token, current), 'duplicateRoutine', current);
  }) as HTMLButtonElement;
  duplicate.className = 'act dup';
  duplicate.dataset.key = `${row.id}:duplicate`;
  const remove = deleteButton(row.id, row.name);
  duplicate.disabled = remove.disabled = !!buffered?.saving;
  const actions = dom.el('div', 'routine-row-actions');
  actions.append(duplicate, remove);
  root.append(choose, enabled, actions);
  if (confirming === row.id)
    deletePrompt(root, row.id, !!buffered?.saving, () => {
      const current = rowBy(row.id);
      if (current) editor.simple(editor.load(token, current), 'deleteRoutine', current);
    });
  return root;
}

function deleteButton(id: string, name: string): HTMLButtonElement {
  const remove = kit.iconButton(icons.icon('trash', 13), `Delete ${name}`, () => {
    confirming = id;
    paint();
  }) as HTMLButtonElement;
  remove.className = 'act del';
  remove.dataset.key = `${id}:delete`;
  return remove;
}

function deletePrompt(root: HTMLElement, id: string, busy: boolean, remove: () => void): void {
  root.classList.add('confirming');
  const prompt = dom.el('div', 'routine-delete');
  prompt.dataset.key = `${id}:confirm`;
  const confirm = button('Delete', () => {
    remove();
    confirming = undefined;
    paint();
  });
  kit.setAction(confirm, { kind: 'line', tone: 'warn' });
  confirm.classList.add('act', 'del-yes');
  confirm.disabled = busy;
  const cancel = button('Cancel', () => {
    confirming = undefined;
    paint();
  });
  cancel.classList.add('act', 'del-no');
  prompt.append(dom.el('span', 'ask', 'Delete this routine?'), confirm, cancel);
  root.append(prompt);
}

function draftRow(buffer: editor.Buffer): HTMLElement {
  const root = dom.el('div', `routine-row wsrow${buffer.id === selected ? ' sel' : ''}`);
  root.dataset.key = buffer.id;
  const choose = button('', () => {
    closeEditor();
    selected = buffer.id;
    confirming = undefined;
    paint();
  });
  choose.className = 'routine-select';
  const summary = dom.el('span', 'routine-summary');
  summary.append(dom.el('span', 'routine-meta', 'Unsaved draft'));
  const title = buffer.draft.name.trim() || 'New routine';
  choose.append(dom.el('span', 'routine-title', title), summary);
  const remove = deleteButton(buffer.id, title);
  remove.disabled = !!buffer.saving;
  const actions = dom.el('div', 'routine-row-actions');
  actions.append(remove);
  root.append(choose, actions);
  if (confirming === buffer.id)
    deletePrompt(root, buffer.id, !!buffer.saving, () => {
      if (selected === buffer.id) {
        closeEditor();
        selected = undefined;
      }
      editor.clear(buffer);
    });
  return root;
}

function newRow(token: RoutineScopeToken): HTMLElement {
  const root = button('', () => {
    closeEditor();
    selected = editor.create(token).id;
    paint();
  });
  root.className = 'wsnew';
  root.append(dom.el('span', 'plus', '＋'), dom.el('span', 'nm', 'New routine'));
  root.dataset.key = 'routine:new';
  return root;
}

function mount(detail: HTMLElement, buffer: editor.Buffer): void {
  const root = dom.el('div', 'routine-editor');
  root.dataset.key = buffer.id;
  const name = dom.el('input', 'routine-name') as HTMLInputElement;
  name.maxLength = 120;
  name.placeholder = 'Routine name';
  name.setAttribute('aria-label', 'Routine name');
  name.oninput = () => {
    editor.edit(buffer, (draft) => {
      draft.name = name.value;
    });
  };
  const task = dom.el('div', 'compose-root routine-input');
  task.innerHTML = markup.composeInputMarkup({
    prefix: `routine-${buffer.id}-`,
    label: 'Describe the recurring task…',
    submit: false
  });
  task.querySelector('.hintkeys')?.remove();
  const blocked = dom.el('div', 'routine-error');
  const native = input.mount({
    input: dom.q(task, '.compose-editor'),
    formatbar: dom.q(task, '.compose-formatbar'),
    owner: () => buffer.id,
    value: () => ({
      pool: buffer.draft.task.attachments
    }),
    opened: () => state.vscode.postMessage({ type: 'refreshSkills' }),
    sources: () => ({
      models: state.ui.state.models,
      tickets: state.ui.state.tickets,
      sessions: state.ui.state.groups.flatMap((group) => group.sessions),
      skills: state.ui.state.skills ?? [],
      workflows: state.ui.state.workflows
    }),
    locked: () => buffer.mode !== 'editing',
    canAttach: () => true,
    attach: (image) => {
      const id = crypto.randomUUID();
      buffer.draft.task.attachments = {
        ...buffer.draft.task.attachments,
        [id]: { kind: 'image', image }
      };
      return id;
    },
    error: (reason) => {
      buffer.error = reason;
      paint();
    },
    changed: () => {
      editor.edit(buffer, (draft) => {
        const value = native.snapshot();
        draft.task.doc = value.doc;
        draft.task.delivered = value.delivered;
      });
      task
        .querySelector('.compose-editor')
        ?.classList.toggle('empty', compose.showComposeHint(buffer.draft.task.doc));
    }
  });
  native.editor.restore(buffer.draft.task.doc, { history: 'fresh' });
  const controls = dom.q(task, '.compose-tools');
  const modelControls = input.choiceControls(controls, () => ({
    models: state.ui.state.models,
    target:
      buffer.draft.task.targetChoice.kind === 'explicit'
        ? buffer.draft.task.targetChoice.target
        : undefined,
    efforts: state.ui.state.efforts,
    allowDefault: true,
    disabled: buffer.mode !== 'editing',
    onPick: (target) => {
      editor.edit(buffer, (draft) => {
        draft.task.targetChoice = target ? { kind: 'explicit', target } : { kind: 'default' };
      });
      paint();
    }
  }));
  dom.q(task, '.compose-attach').onclick = () => {
    const operationId = crypto.randomUUID();
    input.registerFilePick(operationId, buffer.id, (paths) => {
      editor.edit(buffer, (draft) => {
        draft.task.doc = input.appendFiles(draft.task.doc, paths);
        draft.task.delivered = prose
          .deliveryOf(compose.capture(draft.task.doc, draft.task.attachments).wire)
          .trimEnd();
      });
      if (mounted?.buffer === buffer) {
        native.editor.restore(buffer.draft.task.doc, { history: 'fresh' });
        paint();
      }
    });
    state.vscode.postMessage({ type: 'pickFiles', cwd: buffer.scope.launchCwd, operationId });
  };
  const cadence = scheduleChoice(
    'Cadence',
    cadenceChoices,
    () => buffer.draft.schedule.kind,
    (value) => {
      editor.edit(buffer, (draft) => {
        draft.schedule =
          value === 'interval'
            ? { kind: 'interval', hours: 24 }
            : value === 'weekly'
              ? { kind: 'weekly', weekday: 1, time: '09:00' }
              : { kind: 'daily', time: '09:00' };
      });
      paint();
    }
  );
  const time = timePicker.timePicker({
    value: buffer.draft.schedule.kind === 'interval' ? '09:00' : buffer.draft.schedule.time,
    onCommit: (value) => {
      editor.edit(buffer, (draft) => {
        if (draft.schedule.kind !== 'interval') draft.schedule.time = value;
      });
      paint();
    }
  });
  const weekday = scheduleChoice(
    'Weekday',
    weekdays.map((label, index) => [String(index + 1), label]),
    () => (buffer.draft.schedule.kind === 'weekly' ? String(buffer.draft.schedule.weekday) : '1'),
    (value) => {
      editor.edit(buffer, (draft) => {
        if (draft.schedule.kind === 'weekly') draft.schedule.weekday = Number(value);
      });
      paint();
    }
  );
  const hours = numInput.numInput({
    value: buffer.draft.schedule.kind === 'interval' ? buffer.draft.schedule.hours : 24,
    min: 1,
    max: 168,
    label: 'Hours between reminders',
    onCommit: (value) =>
      editor.edit(buffer, (draft) => {
        if (draft.schedule.kind === 'interval') draft.schedule.hours = value;
      })
  });
  const cadenceRow = dom.el('div', 'routine-cadence');
  cadenceRow.append(
    cadence.wrap,
    weekday.wrap,
    time.wrap,
    hours,
    dom.el('span', 'routine-timezone', Intl.DateTimeFormat().resolvedOptions().timeZone)
  );
  const status = dom.el('div', 'routine-status');
  const actions = dom.el('div', 'routine-actions');
  const run = button('Run now', () => {
    stash();
    editor.run(buffer, rowBy(buffer.id));
  });
  kit.setAction(run, { kind: 'fill', tone: 'none' });
  run.classList.add('ffoot-act');
  run.dataset.routineRun = buffer.id;
  const edit = button('Edit', () => {
    if (buffer.mode === 'editing') {
      stash();
      editor.save(buffer);
      return;
    }
    buffer.mode = 'editing';
    paint();
    name.focus();
  });
  edit.classList.add('routine-edit');
  edit.setAttribute('aria-live', 'polite');
  const primary = dom.el('div', 'routine-controls');
  primary.append(run, edit);
  const association = dom.el('div', 'routine-association');
  actions.append(primary, association);
  const history = dom.el('div', 'routine-history');
  root.append(name, task, cadenceRow, status, actions, blocked, history);
  if (buffer.draft.task.savedFromCwd !== buffer.scope.launchCwd)
    root.append(
      dom.el(
        'p',
        'routine-meta',
        `File references were saved from ${buffer.draft.task.savedFromCwd}`
      )
    );
  detail.replaceChildren(root);
  mounted = {
    buffer,
    root,
    input: native,
    choices: modelControls,
    name,
    cadence,
    time,
    weekday,
    hours,
    status,
    history,
    error: blocked,
    edit,
    run,
    association
  };
}

function paintEdit(control: HTMLButtonElement, buffer: editor.Buffer): void {
  const editing = buffer.mode === 'editing';
  control.disabled =
    !!control.dataset.result || !!buffer.saving || !!buffer.loading || !!buffer.conflict;
  if (control.dataset.result) return;
  const label = editing ? (buffer.saving ? 'Saving…' : 'Save') : 'Edit';
  if (control.textContent !== label) control.textContent = label;
}

function button(label: string, press: () => void): HTMLButtonElement {
  const control = kit.action({ kind: 'line', tone: 'none' }, label);
  control.classList.add('fbtn');
  control.onclick = press;
  return control;
}

function postSession(type: 'openRoutineSession' | 'recheckRoutine', row: RoutineRowView): void {
  const view = scope();
  if (!view || !row.runId) return;
  state.vscode.postMessage({
    type,
    scope: view.scope,
    operationId: crypto.randomUUID(),
    id: row.id,
    runId: row.runId
  });
}

export function runSaved(id: string): void {
  const view = scope();
  const row = rowBy(id);
  if (!view || !row || !row.due) return;
  editor.runSaved(view.scope, row);
}

function cadenceLabel(schedule: types.Schedule): string {
  return schedule.kind === 'interval'
    ? `Every ${schedule.hours} hours`
    : `${schedule.kind === 'daily' ? 'Daily' : 'Weekly'} at ${schedule.time}`;
}

const cadenceChoices: [string, string][] = [
  ['daily', 'Daily'],
  ['weekly', 'Weekly'],
  ['interval', 'Every N hours']
];
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function scheduleChoice(
  label: string,
  options: [string, string][],
  value: () => string,
  pick: (value: string) => void
): kit.DropdownTrigger {
  const control = kit.dropdownTrigger('', 'routine-choice');
  control.button.setAttribute('aria-label', label);
  kit.opensMenu(
    control.wrap,
    control.button,
    'start',
    (menu) => {
      for (const [key, text] of options)
        menu.append(
          kit.menuItem(text, key === value(), 'one', () => {
            kit.closeMenu();
            pick(key);
            control.button.focus();
          })
        );
    },
    true
  );
  return control;
}
