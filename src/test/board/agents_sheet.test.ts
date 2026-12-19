import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cardView,
  groupView,
  modelView,
  openAgents,
  openPanel,
  openSettings,
  openReplySettings,
  replySuggestionWorker as worker,
  stateMessage,
  switchLabel,
  switchRow,
  switchedOn
} from '../harness';
import type { Panel } from '../harness';

/**
 * Agents: its word on the bottom hub, and the mode of the drawer that word
 * opens. The three switches arrive as the pushed flags `orchestrators`,
 * `skipPermissions` and `executionCapture`; the verb list is `core/verbs.ts`.
 * These scenarios hold what the word and the drawer draw from them and what a
 * press posts. Onboarding's own row is `onboarding.test.ts`.
 */

const $ = (p: Panel, sel: string): HTMLElement | null =>
  p.window.document.querySelector<HTMLElement>(sel);

const word = (p: Panel): HTMLElement => {
  const node = $(p, '#bottomhub .agents-tab');
  assert.ok(node, 'no Agents word on the bottom hub');
  return node;
};
const dot = (p: Panel): HTMLElement => {
  const node = word(p).querySelector<HTMLElement>('.dot');
  assert.ok(node, 'the Agents word carries no dot');
  return node;
};

const board = () => [groupView({ sessions: [cardView({ pid: 1 })] })];
function push(p: Panel, orchestrators: boolean): void {
  p.push(stateMessage(board(), { orchestrators }));
}

const count = (drawer: HTMLElement): string | null | undefined =>
  drawer.querySelector('.bdlist .commands .d')?.textContent;
const gated = (drawer: HTMLElement): HTMLElement => {
  const node = drawer.querySelector<HTMLElement>('.bddetail .group.gated');
  assert.ok(node, 'no With Orchestration group');
  return node;
};
const verbs = (group: Element): string[] =>
  [...group.querySelectorAll('.verb code')].map((c) => c.textContent ?? '');
const REFUSAL = 'Session verbs are off. Turn on Orchestration in Agents on the hub.';

describe('Agents on the bottom hub', () => {
  it('is the live first word on the hub', (t) => {
    const p = openPanel(t);
    push(p, false);
    assert.equal(word(p).getAttribute('aria-disabled'), null);
    assert.equal(word(p).textContent, 'Agents');
    assert.equal($(p, '#bottomhub .interactions-tab'), null);
    const words = [...p.window.document.querySelectorAll('#bottomhub [data-drawer-mode]')].map(
      (b) => b.getAttribute('data-drawer-mode')
    );
    assert.deepEqual(words, ['agents', 'workflows', 'routines', 'remote', 'warm', 'awake']);
  });

  it('lights its dot and says so while Orchestration is on', (t) => {
    const p = openPanel(t);
    push(p, false);
    assert.equal(dot(p).className, 'dot');
    assert.equal(word(p).dataset.tip, 'Orchestration off');
    push(p, true);
    assert.equal(dot(p).className, 'dot on');
    assert.equal(word(p).dataset.tip, 'Orchestration on');
    push(p, false);
    assert.equal(dot(p).className, 'dot');
  });

  it('opens its own mode of the drawer, titled and noted', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    assert.ok(drawer.classList.contains('agents'));
    assert.ok(drawer.classList.contains('columns'));
    assert.equal($(p, '#bottomdrawer-head .ttl')?.textContent, 'Agents');
    assert.equal(
      $(p, '#bottomdrawer-note')?.textContent,
      'What sessions may do to each other, and how new ones start.'
    );
    assert.equal(word(p).getAttribute('aria-expanded'), 'true');
  });

  it('returns the focus to the word when the drawer shuts', (t) => {
    const p = openPanel(t);
    push(p, false);
    openAgents(p);
    p.window.document.dispatchEvent(
      new p.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );
    assert.ok($(p, '#bottomdrawer')?.hidden);
    assert.equal(p.window.document.activeElement, word(p));
  });
});

describe('the Agents drawer’s settings', () => {
  it('draws common switches and omits reply suggestions without a worker', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    assert.equal(
      drawer.querySelector('.bddetail .column-head .column-title')?.textContent,
      'Settings'
    );
    assert.deepEqual([...drawer.querySelectorAll('.bddetail [role="switch"]')].map(switchLabel), [
      'Orchestration',
      'Skip permissions',
      'Execution capture'
    ]);
    assert.equal(drawer.querySelector('[data-key="agents:reply-settings"]'), null);
    assert.equal(drawer.querySelector('.bdlist [role="switch"], .bdlist .dual-config'), null);
    const settings = drawer.querySelector<HTMLButtonElement>('.bdlist [aria-current]');
    assert.ok(settings);
    assert.equal(switchLabel(settings), 'Settings');
    openCommands(drawer);
    const model = modelView();
    p.push(stateMessage(board(), { models: [model], efforts: { [model.value]: 'high' } }));
    assert.equal(settings.querySelector('.d')?.textContent, 'Opus 5.5 (1M) · high');
    p.push(stateMessage(board(), { model: 'custom-id' }));
    assert.equal(settings.querySelector('.d')?.textContent, 'custom-id');
    settings.click();
    assert.ok(drawer.querySelector('.bddetail .dual-config'));
    assert.equal(settings.getAttribute('aria-current'), 'true');
  });

  it('opens reply settings in the detail column and returns to Commands', (t) => {
    const p = openPanel(t);
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    const drawer = openAgents(p);
    const title = () => drawer.querySelector('.bddetail .column-title')?.textContent;
    const row = drawer.querySelector<HTMLButtonElement>(
      '.bdlist [data-key="agents:reply-settings"]'
    );
    assert.equal(title(), 'Settings');
    assert.ok(row, 'missing Reply suggestions row in Settings');
    assert.equal(row.textContent, 'Reply suggestions beta');
    assert.equal(drawer.querySelector('input[aria-label="Worker idle timeout"]'), null);
    p.posted.length = 0;
    const detail = openReplySettings(drawer);
    assert.equal(title(), 'Reply suggestions');
    assert.equal(row.getAttribute('aria-current'), 'true');
    assert.equal(detail.contains(switchRow(drawer, 'Enable reply suggestions')), true);
    assert.deepEqual(p.posted, []);

    openCommands(drawer);
    assert.equal(title(), 'Commands');
    assert.equal(row.getAttribute('aria-current'), null);
    assert.equal(p.window.document.activeElement, drawer.querySelector('.commands'));

    openReplySettings(drawer);
    p.push(stateMessage(board()));
    assert.equal(title(), 'Settings');
    assert.equal(drawer.contains(row), false);
  });

  it('enables reply suggestions independently of Orchestration', (t) => {
    const p = openPanel(t);
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    const row = switchRow(openReplySettings(openAgents(p)), 'Enable reply suggestions');
    assert.equal(switchedOn(row), false);
    row.click();
    assert.deepEqual(p.posted.at(-1), {
      type: 'setFlag',
      key: 'replySuggestionsEnabled',
      on: true
    });
    p.push(stateMessage(board(), { replySuggestionWorker: worker, replySuggestionsEnabled: true }));
    assert.equal(switchedOn(row), true);
  });

  it('edits the worker idle timeout in seconds and follows the host value', (t) => {
    const p = openPanel(t);
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    const field = openReplySettings(openAgents(p)).querySelector<HTMLInputElement>(
      'input[aria-label="Worker idle timeout"]'
    );
    assert.ok(field, 'missing idle timeout field');
    assert.equal(field.value, '30');
    field.focus();
    field.value = '75';
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    assert.equal(field.value, '75');
    field.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(p.posted.at(-1), { type: 'setReplySuggestionIdle', seconds: 75 });
    p.push(
      stateMessage(board(), {
        replySuggestionWorker: { ...worker, idle: { ...worker.idle, seconds: 60 } }
      })
    );
    assert.equal(field.value, '60');
  });

  it('offers the worker models and only the selected model’s efforts', (t) => {
    const p = openPanel(t);
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    const drawer = openReplySettings(openAgents(p));
    const model = drawer.querySelector<HTMLElement>(
      'button[aria-label="Worker model: Sonnet 5.5"]'
    );
    const effort = drawer.querySelector<HTMLElement>('button[aria-label="Worker effort: low"]');
    assert.ok(model && effort, 'missing worker model or effort selector');
    assert.equal(model.querySelector('.nm')?.textContent, 'Sonnet 5.5');
    assert.equal(effort.querySelector('.nm')?.textContent, 'low');
    effort.click();
    const options = () => [
      ...p.window.document.querySelectorAll<HTMLElement>(
        '.fmenu:not([hidden]) [role="menuitemradio"]'
      )
    ];
    assert.deepEqual(
      options().map((option) => option.querySelector('.nm')?.textContent),
      ['medium', 'low']
    );
    options()[0]?.click();
    assert.equal(effort.getAttribute('aria-expanded'), 'false');
    assert.equal(p.window.document.activeElement, effort);
    assert.deepEqual(p.posted.at(-1), {
      type: 'setReplySuggestionWorker',
      model: 'claude-sonnet-5-5',
      effort: 'medium'
    });
    p.push(stateMessage(board(), { replySuggestionWorker: { ...worker, effort: 'medium' } }));
    assert.equal(effort.querySelector('.nm')?.textContent, 'medium');
    model.click();
    assert.deepEqual(
      options().map((option) => option.querySelector('.nm')?.textContent),
      ['Sonnet 5.5', 'Haiku 5.5']
    );
    const menu = options()[1];
    p.push(stateMessage(board(), { replySuggestionWorker: { ...worker, effort: 'medium' } }));
    assert.equal(options()[1], menu, 'an unrelated push preserves the open menu');
    menu?.click();
    assert.deepEqual(p.posted.at(-1), {
      type: 'setReplySuggestionWorker',
      model: 'claude-haiku-5-5',
      effort: 'low'
    });
    p.push(
      stateMessage(board(), { replySuggestionWorker: { ...worker, model: 'claude-haiku-5-5' } })
    );
    assert.equal(model.querySelector('.nm')?.textContent, 'Haiku 5.5');
    assert.equal(effort.querySelector('.nm')?.textContent, 'low');
    effort.click();
    assert.deepEqual(
      options().map((option) => option.querySelector('.nm')?.textContent),
      ['low']
    );
    p.push(stateMessage(board(), { replySuggestionWorker: worker }));
    assert.equal(effort.getAttribute('aria-expanded'), 'false', 'a changed worker closes its menu');
    assert.equal(options().length, 0);
    assert.equal(p.window.document.activeElement, effort);
  });

  it('shows Orchestration state through the switch alone', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    const row = switchRow(drawer, 'Orchestration');
    assert.equal(row.querySelector('.t')?.textContent, 'Orchestration');
    assert.equal(row.getAttribute('aria-checked'), 'false');
    assert.equal(
      row.querySelector('.d')?.textContent,
      'Let sessions act on each other: message, start, end, rename and warm them. Machine-wide.'
    );
    push(p, true);
    const enabled = switchRow(drawer, 'Orchestration');
    assert.equal(enabled.querySelector('.t')?.textContent, 'Orchestration');
    assert.equal(enabled.getAttribute('aria-checked'), 'true');
    assert.equal(switchedOn(enabled), true);
  });
});

function openCommands(drawer: HTMLElement): void {
  const button = drawer.querySelector<HTMLButtonElement>('.bdlist .commands');
  assert.ok(button);
  button.click();
  assert.equal(button.getAttribute('aria-current'), 'true');
}

describe('the Agents drawer’s commands', () => {
  it('lists every verb under Always or With Orchestration', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    openCommands(drawer);
    assert.equal(
      drawer.querySelector('.bddetail .column-head .column-title')?.textContent,
      'Commands'
    );
    const always = drawer.querySelector('.bddetail .group:not(.gated)');
    assert.ok(always, 'no Always group');
    assert.match(always.querySelector('.ghead')?.textContent ?? '', /^Always/);
    assert.deepEqual(verbs(always), ['list', 'models']);
    assert.match(gated(drawer).querySelector('.ghead')?.textContent ?? '', /^With Orchestration/);
    assert.deepEqual(verbs(gated(drawer)), [
      'send',
      'answer',
      'spawn',
      'end',
      'rename',
      'warm',
      'wait',
      'step',
      'routine',
      'attach',
      'fetch-file'
    ]);
    assert.equal(
      always.querySelector('.verb .what')?.textContent,
      'See every session on this machine, its status and transcript.'
    );
  });

  it('dims the gated group and shows the refusal while Orchestration is off', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    openCommands(drawer);
    assert.equal(count(drawer), '2 of 13 available');
    assert.ok(gated(drawer).classList.contains('off'));
    const refusal = gated(drawer).querySelector('.refusal');
    assert.ok(refusal, 'no refusal line while off');
    assert.match(refusal.textContent ?? '', new RegExp(REFUSAL.replace(/\./g, '\\.')));
  });

  it('lifts the dimming and the refusal once a push says it is on', (t) => {
    const p = openPanel(t);
    push(p, false);
    const drawer = openAgents(p);
    openCommands(drawer);
    push(p, true);
    assert.equal(count(drawer), '13 of 13 available');
    assert.ok(!gated(drawer).classList.contains('off'));
    assert.equal(gated(drawer).querySelector('.refusal'), null);
    push(p, false);
    assert.equal(count(drawer), '2 of 13 available');
  });
});

describe('the settings dialog after Agents moved out', () => {
  it('has no Agents tab and no agent switch', (t) => {
    const p = openPanel(t);
    push(p, false);
    const dialog = openSettings(p);
    const tabs = [...dialog.querySelectorAll('[role="tab"]')].map((b) => b.textContent);
    assert.ok(!tabs.includes('Agents'), `tabs: ${tabs.join(', ')}`);
    assert.equal(dialog.querySelector('#settings-agents'), null);
    const labels = [...dialog.querySelectorAll('.mrow')].map(switchLabel);
    for (const gone of ['Orchestration', 'Skip permissions', 'Execution capture'])
      assert.ok(!labels.includes(gone), `${gone} is still in the settings dialog`);
  });
});
