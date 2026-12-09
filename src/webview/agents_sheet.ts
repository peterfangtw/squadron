/**
 * Agents on the drawer: the bar word's dot; on the left the agent switches
 * (`board_settings.ts` `agentSettings`). On the right, Commands or the selected
 * Reply suggestions settings.
 *
 * Paint only. The switches are the pushed flags; what the column says follows
 * `ui.state.orchestrators`, not a flip in flight. The frame's open and close
 * stay in `bottom_drawer.ts`.
 */

import * as verbs from '../core/verbs';
import { $, el, q } from './dom';
import { agentSettings, catalogMenu, effortPick } from './board_settings';
import * as bottomDrawer from './bottom_drawer';
import * as holds from './holds';
import { closeMenu, dropdownTrigger, heldOpen, morph, opensMenu, switchRow } from './kit';
import * as numInput from './num_input';
import * as replyPrediction from './reply_prediction';
import { ui, vscode } from './state';
import * as sheetParts from './sheet_parts';
import type { HubWord } from './bottom_drawer_modes';

let showingReplySettings = false;

export function agentsBar(): HubWord {
  return ui.state.orchestrators
    ? { tone: 'on', tip: 'Orchestration on' }
    : { tip: 'Orchestration off' };
}

export function paintAgentsSheet(): void {
  const on = ui.state.orchestrators;
  const body = $('bottomdrawer-body');
  const list = q(body, '.bdlist');
  const detail = q(body, '.bddetail');
  const worker = ui.state.replySuggestionWorker;
  if (bottomDrawer.takeArrival() || (showingReplySettings && !worker)) {
    showingReplySettings = false;
    detail.scrollTop = 0;
  }
  if (!showingReplySettings && heldOpen(detail)) closeMenu();
  morph(list, settings());
  morph(
    detail,
    worker && showingReplySettings ? replySettings(worker) : commands(on),
    (from, to) => {
      if (
        from === document.activeElement &&
        from instanceof HTMLInputElement &&
        to instanceof HTMLInputElement
      )
        to.value = from.value;
      if (!from.classList.contains('reply-worker') || !heldOpen(from)) return true;
      if (from.dataset.selection === to.dataset.selection) return false;
      const trigger = from.querySelector<HTMLButtonElement>('[aria-expanded="true"]');
      closeMenu();
      trigger?.focus();
      return true;
    }
  );
}

function settings(): HTMLElement[] {
  const [orchestration, ...rest] = agentSettings();
  if (!orchestration) return [];
  orchestration.dataset.key = 'agents:orchestration';
  return [
    sheetParts.columnHead('agents:settings-title', 'Settings'),
    ...(ui.state.replySuggestionWorker ? [replySettingsRow()] : []),
    orchestration,
    ...rest
  ];
}

function replySettingsRow(): HTMLElement {
  const row = el(
    'button',
    showingReplySettings ? 'mrow reply-settings drilled' : 'mrow reply-settings'
  );
  row.dataset.key = 'agents:reply-settings';
  if (showingReplySettings) row.setAttribute('aria-current', 'true');
  const value = el('span', 'val');
  value.append(el('i', 'into'));
  const label = el('span', 'txt t', 'Reply suggestions');
  label.append(' ', el('span', 'tag', 'beta'));
  row.append(label, value);
  row.onclick = () => {
    if (!showingReplySettings) {
      showDetail(true);
      q($('bottomdrawer-body'), '.bddetail [data-key="agents:back-to-commands"]').focus();
    }
  };
  return row;
}

function showDetail(reply: boolean): void {
  showingReplySettings = reply;
  paintAgentsSheet();
  q($('bottomdrawer-body'), '.bddetail').scrollTop = 0;
}

function predictionRow(): HTMLElement {
  const row = el('button', 'mrow');
  row.dataset.key = 'agents:reply-prediction';
  const value = el('span', 'val');
  value.append(el('i', 'into'));
  row.append(el('span', 'txt t', 'View last suggestion'), value);
  row.onclick = () => {
    bottomDrawer.close('taken');
    replyPrediction.open();
  };
  return row;
}

function replySettings(worker: NonNullable<StateMessage['replySuggestionWorker']>): HTMLElement[] {
  const head = sheetParts.columnHead('agents:reply-title', 'Reply suggestions');
  const back = el('button', 'fbtn', 'Back to commands');
  back.dataset.key = 'agents:back-to-commands';
  back.onclick = () => {
    showDetail(false);
    q($('bottomdrawer-body'), '.bdlist .reply-settings').focus();
  };
  head.append(back);
  const toggle = switchRow(
    'Enable reply suggestions',
    'Suggest editable replies. The latest exchange is sent using your Claude account.',
    holds.flags.shown('replySuggestionsEnabled', ui.state.replySuggestionsEnabled ?? false),
    (next) => {
      holds.flags.hold('replySuggestionsEnabled', next);
      vscode.postMessage({ type: 'setFlag', key: 'replySuggestionsEnabled', on: next });
    },
    undefined,
    'switch'
  );
  toggle.dataset.key = 'agents:reply-enabled';
  return [
    head,
    toggle,
    workerPills(worker),
    idleTimeout(worker.idle),
    ...(replyPrediction.available() ? [predictionRow()] : [])
  ];
}

function workerPills(worker: NonNullable<StateMessage['replySuggestionWorker']>): HTMLElement {
  const row = el('div', 'reply-worker');
  row.dataset.key = 'agents:reply-worker';
  row.dataset.selection = JSON.stringify([worker.model, worker.effort, worker.models]);
  const selected = worker.models.find((model) => model.value === worker.model);
  const model = dropdownTrigger(selected?.name ?? worker.model, 'model');
  const effort = dropdownTrigger(worker.effort, 'effort');
  model.wrap.dataset.key = 'agents:reply-model';
  effort.wrap.dataset.key = 'agents:reply-effort';
  model.button.setAttribute('aria-label', `Worker model: ${model.label.textContent}`);
  effort.button.setAttribute('aria-label', `Worker effort: ${worker.effort}`);
  model.button.dataset.tip = 'Worker model';
  effort.button.dataset.tip = 'Worker effort';
  effort.button.disabled = !selected?.efforts?.length;

  model.wrap.append(
    opensMenu(
      model.wrap,
      model.button,
      'end',
      (menu) => {
        const current = ui.state.replySuggestionWorker;
        if (!current) return;
        catalogMenu(menu, current.models, current.model, (picked) => {
          if (picked.value !== current.model && picked.defaultEffort !== undefined) {
            vscode.postMessage({
              type: 'setReplySuggestionWorker',
              model: picked.value,
              effort: picked.defaultEffort
            });
          }
          closeMenu();
          model.button.focus();
        });
      },
      true
    )
  );
  effort.wrap.append(
    opensMenu(
      effort.wrap,
      effort.button,
      'end',
      (menu) => {
        const current = ui.state.replySuggestionWorker;
        if (!current) return;
        const selected = current.models.find((model) => model.value === current.model);
        for (const { value } of selected?.efforts ?? []) {
          menu.append(
            effortPick(
              value,
              value === current.effort,
              () => {
                if (value !== current.effort) {
                  vscode.postMessage({
                    type: 'setReplySuggestionWorker',
                    model: current.model,
                    effort: value
                  });
                }
                closeMenu();
                effort.button.focus();
              },
              value === selected?.defaultEffort
            )
          );
        }
      },
      true
    )
  );
  const pills = el('div', 'reply-worker-pills');
  pills.append(model.wrap, effort.wrap);
  row.append(el('span', null, 'Worker'), pills);
  return row;
}

function idleTimeout(
  figure: NonNullable<StateMessage['replySuggestionWorker']>['idle']
): HTMLElement {
  const row = el('label', 'mrow reply-idle');
  row.dataset.key = 'agents:reply-idle';
  const name = 'Worker idle timeout';
  const description = el('span', 'txt');
  description.append(
    el('span', 't', name),
    el('span', 'd', 'The worker closes sooner if its provider’s cache TTL is shorter.')
  );
  const value = el('span', 'val');
  value.append(
    numInput.numInput({
      value: figure.seconds,
      min: figure.min,
      max: figure.max,
      label: name,
      onCommit: (seconds) => vscode.postMessage({ type: 'setReplySuggestionIdle', seconds })
    }),
    el('span', null, 'sec')
  );
  row.append(description, value);
  return row;
}

function commands(on: boolean): HTMLElement[] {
  const always = verbs.VERBS.filter((v) => !v.write);
  const gated = verbs.VERBS.filter((v) => v.write);
  const head = sheetParts.columnHead('agents:commands-title', 'Commands');
  const available = on ? verbs.VERBS.length : always.length;
  head.append(el('span', 'summary', `${available} of ${verbs.VERBS.length} available`));
  const open = group('agents:always', 'Always', 'read only', always);
  const shut = group('agents:gated', 'With Orchestration', on ? 'on' : 'off', gated);
  shut.classList.add('gated');
  if (!on) {
    shut.classList.add('off');
    const refusal = el('p', 'refusal', 'An agent that runs one is refused: ');
    refusal.append(el('q', null, verbs.ORCHESTRATION_OFF));
    shut.append(refusal);
  }
  return [head, open, shut];
}

function group(key: string, title: string, when: string, rows: readonly verbs.Verb[]): HTMLElement {
  const box = el('div', 'group');
  box.dataset.key = key;
  const ghead = el('div', 'ghead', `${title} `);
  ghead.append(el('span', 'when', when));
  box.append(ghead);
  for (const verb of rows) {
    const row = el('div', 'verb');
    row.dataset.key = `${key}:${verb.name}`;
    row.append(el('code', null, verb.name), el('span', 'what', verb.what));
    box.append(row);
  }
  return box;
}
