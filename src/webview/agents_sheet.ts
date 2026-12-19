import * as verbs from '../core/verbs';
import { $, el, q } from './dom';
import {
  agentSettings,
  defaultsSummary,
  catalogMenu,
  effortPick,
  modelDefaults
} from './board_settings';
import * as bottomDrawer from './bottom_drawer';
import * as holds from './holds';
import {
  closeMenu,
  dropdownTrigger,
  heldOpen,
  morph,
  opensMenu,
  paintIfChanged,
  switchRow
} from './kit';
import * as mcpSheet from './mcp_sheet';
import * as numInput from './num_input';
import * as replyPrediction from './reply_prediction';
import { ui, vscode } from './state';
import * as sheetParts from './sheet_parts';
import type { HubWord } from './bottom_drawer_modes';

type Detail = 'settings' | 'commands' | 'reply' | 'mcp';
let selected: Detail = 'settings';

export function resetAgents(): void {
  mcpSheet.leaveMcpDetail();
  selected = 'settings';
}

export function backFromMcp(): boolean {
  if (selected !== 'mcp') return false;
  showDetail('settings');
  return true;
}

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
  if (
    bottomDrawer.takeArrival() ||
    (selected === 'reply' && !worker) ||
    (selected === 'mcp' && !ui.state.mcp?.summary)
  ) {
    if (heldOpen(detail)) closeMenu();
    resetAgents();
    detail.scrollTop = 0;
  }
  morph(list, navigation());
  if (selected === 'settings') {
    morph(detail, settings(), (from) => from.dataset.key !== 'agents:defaults');
    paintDefaults();
    return;
  }
  if (selected === 'mcp') {
    mcpSheet.paintMcpDetail(detail, sheetParts.columnHead('agents:mcp-title', 'MCP servers'));
    return;
  }
  morph(
    detail,
    worker && selected === 'reply' ? replySettings(worker) : commands(on),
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

// The picker handlers close over the catalog and their own DOM nodes. Replace
// them together after a settings change, once the open picker has finished.
function paintDefaults(): void {
  if (selected !== 'settings' || !bottomDrawer.isModeOpen('agents')) return;
  const slot = q($('bottomdrawer-body'), '[data-key="agents:defaults"]');
  if (heldOpen(slot, paintDefaults)) return;
  const { models, model, contextWindow, efforts } = ui.state;
  paintIfChanged(slot, JSON.stringify([models, model, contextWindow, efforts]), () => {
    const focused = [...slot.querySelectorAll('.mrow')].findIndex(
      (row) => row === document.activeElement
    );
    slot.replaceChildren(modelDefaults());
    if (focused >= 0) {
      const rows = slot.querySelectorAll<HTMLElement>('.mrow');
      (rows[focused] ?? rows[0])?.focus({ preventScroll: true });
    }
  });
}

function settings(): HTMLElement[] {
  const defaults = el('div');
  defaults.dataset.key = 'agents:defaults';
  return [sheetParts.columnHead('agents:settings-title', 'Settings'), defaults, ...agentSettings()];
}

function navigation(): HTMLElement[] {
  const available = ui.state.orchestrators
    ? verbs.VERBS.length
    : verbs.VERBS.filter((v) => !v.write).length;
  return [
    summaryRow('settings', 'Settings', defaultsSummary()),
    ...(ui.state.mcp?.summary ? [mcpSettingsRow(ui.state.mcp)] : []),
    ...(ui.state.replySuggestionWorker ? [replySettingsRow()] : []),
    summaryRow('commands', 'Commands', available + ' of ' + verbs.VERBS.length + ' available')
  ];
}

function summaryRow(page: Detail, title: string, summary: string): HTMLElement {
  const label = el('span', 'txt');
  label.append(el('span', 't', title), el('span', 'd', summary));
  return settingsRow(page, page, label);
}

function mcpSettingsRow(mcp: McpView): HTMLElement {
  const label = el('span', 'txt');
  const summary = el('span', 'd');
  summary.append(el('i', 'dot'), mcp.summary ?? '');
  label.append(el('span', 't', 'MCP servers'), summary);
  const row = settingsRow('mcp', 'mcpgo', label);
  row.classList.toggle('needs', !!mcp.summaryWants);
  row.classList.toggle(
    'connected',
    mcp.groups.length > 0 &&
      mcp.groups.every((group) =>
        group.servers.every((server) => server.brands.every((cell) => cell.state === 'ok'))
      )
  );
  return row;
}

function replySettingsRow(): HTMLElement {
  const label = el('span', 'txt t', 'Reply suggestions');
  label.append(' ', el('span', 'tag', 'beta'));
  return settingsRow('reply', 'reply-settings', label);
}

function settingsRow(page: Detail, style: string, label: HTMLElement): HTMLElement {
  const row = el('button', 'mrow ' + style);
  row.dataset.key = 'agents:' + page + '-settings';
  if (selected === page) {
    row.classList.add('drilled');
    row.setAttribute('aria-current', 'true');
  }
  const value = el('span', 'val');
  value.append(el('i', 'into'));
  row.append(label, value);
  row.onclick = () => {
    if (selected === page) return;
    showDetail(page);
  };
  return row;
}

function showDetail(next: Detail): void {
  if (selected === 'mcp') mcpSheet.leaveMcpDetail();
  closeMenu();
  selected = next;
  paintAgentsSheet();
  const body = $('bottomdrawer-body');
  q(body, '.bddetail').scrollTop = 0;
  q(body, '.bdlist [aria-current]').focus();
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
