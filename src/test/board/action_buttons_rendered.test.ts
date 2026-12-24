import * as assert from 'node:assert/strict';
import { after, describe, it, type TestContext } from 'node:test';
import { ACTION_TOKENS } from '../../ui/action_class';
import * as h from '../harness';
import {
  compareSpecificity,
  exceptionOf,
  matchesAt,
  panelRules,
  sheetOwned,
  rulesOf,
  shown,
  specificity,
  specificityAt,
  type Rule
} from './stylesheet_rules';
import { ROWS } from './action_buttons_rows';

/**
 * Every ranked action button, rendered, against the whole stylesheet. Each
 * row of `action_buttons_rows.ts` renders one surface in each state its
 * buttons can be in, then four things are read off the real document:
 *
 * - **inventory** — each hook the state shows carries the classes its rank
 *   names, so a surface that has not migrated goes red;
 * - **one kind** — no shown action element carries two kinds, or a tone alone;
 * - **cascade** — no rule outside the sheet that matches a shown action
 *   element sets a property the sheet owns, unless it carries a cascade
 *   exception; an exception must also win every sheet-owned longhand it sets
 *   against each sheet rule matching the same element that sets it, by
 *   specificity or, tied, by coming later; one that matched no rendered
 *   element after every row ran is stale;
 * - **one fill** — at most one shown filled button per root, apart from the
 *   states the task names.
 *
 * jsdom has no layout and no pointer, so "matches" takes every dynamic
 * pseudo-class as true (`matchesAt`) and "shown" is `[hidden]` and computed
 * `display: none` only. Nor does jsdom's cascade weigh specificity (it picked
 * a (0,1,0) sheet colour over a (0,2,0) surface one, 2026-12-22), so whether
 * an exception wins is read off the selector text (`specificityAt`).
 */

const SHEET = 'action_buttons';
const KINDS = ['action-fill', 'action-line', 'action-text'];
const TONES = ACTION_TOKENS.filter((token) => !KINDS.includes(token));

const isCascadeException = (rule: Rule): boolean => {
  const exception = exceptionOf(rule);
  return exception !== undefined && exception !== 'malformed' && exception.kind === 'cascade';
};

/** The stylesheet a guard reads, and the cascade exceptions it saw match. */
type Cascade = { rules: readonly Rule[]; matched: Set<Rule> };

const cascadeOf = (rules: readonly Rule[]): Cascade => ({ rules, matched: new Set() });

const panel = cascadeOf(panelRules());
const stateCount = ROWS.reduce((n, row) => n + row.states.length, 0);
let statesRan = 0;

const actionTokens = (el: Element): string[] =>
  [...el.classList].filter((name) => ACTION_TOKENS.includes(name)).sort();

const describeEl = (el: Element): string =>
  `<${el.tagName.toLowerCase()} class="${el.className}">${(el.textContent ?? '').trim().slice(0, 30)}`;

/**
 * Hooks with no shown element, and every shown element of a hook that carries
 * other classes than its rank's.
 */
function inventory(root: Element, expect: Readonly<Record<string, string>>): string[] {
  return Object.entries(expect).flatMap(([hook, classes]) => {
    const all = [...root.querySelectorAll(hook)];
    if (all.length === 0) return [`${hook}: not rendered`];
    const visible = all.filter(shown);
    if (visible.length === 0) return [`${hook}: not shown`];
    const want = classes.split(' ').sort().join(' ');
    return visible.flatMap((el) => {
      const have = actionTokens(el).join(' ');
      return have === want ? [] : [`${hook}: has "${have}", wants "${want}" on ${describeEl(el)}`];
    });
  });
}

function shownActions(root: Element): Element[] {
  const selector = ACTION_TOKENS.map((token) => `.${token}`).join(', ');
  return [...root.querySelectorAll(selector)].filter(shown);
}

/** Two kinds, or none, or a tone off the outlined kind. */
function kindFindings(actions: readonly Element[]): string[] {
  return actions.flatMap((el) => {
    const tokens = actionTokens(el);
    const kinds = tokens.filter((token) => KINDS.includes(token));
    const found = kinds.length === 1 ? [] : [`${kinds.length} kinds on ${describeEl(el)}`];
    if (!tokens.includes('action-line')) {
      for (const tone of tokens.filter((token) => TONES.includes(token)))
        found.push(`${tone} without action-line on ${describeEl(el)}`);
    }
    return found;
  });
}

function cascadeFindings(actions: readonly Element[], cascade: Cascade): string[] {
  const at = new Map(cascade.rules.map((rule, i) => [rule, i]));
  const sheet = cascade.rules.filter((rule) => rule.module === SHEET);
  return actions.flatMap((el) =>
    cascade.rules
      .filter((rule) => rule.module !== SHEET && [...rule.decls.keys()].some(sheetOwned))
      .filter((rule) => matchesAt(el, rule.selector))
      .flatMap((rule) => {
        if (isCascadeException(rule)) {
          cascade.matched.add(rule);
          return lostLonghands(el, rule, sheet, at);
        }
        const owned = [...rule.decls.keys()].filter(sheetOwned).join(', ');
        return [`${rule.module}: ${rule.selector} sets ${owned} on ${describeEl(el)}`];
      })
  );
}

/**
 * Each sheet-owned longhand a cascade exception sets that a sheet rule
 * matching the same element takes back: the sheet rule is more specific, or
 * as specific and later. An exception inside `@layer` loses every one to the
 * unlayered sheet, and one carrying `!important` is refused rather than
 * weighed (`stylesheet_rules.ts`, Limits).
 */
function lostLonghands(
  el: Element,
  exception: Rule,
  sheet: readonly Rule[],
  at: ReadonlyMap<Rule, number>
): string[] {
  const mine = specificityAt(el, exception.selector);
  if (!mine) return [];
  const owned = [...exception.decls.keys()].filter(sheetOwned);
  const head = `${exception.module}: ${exception.selector}`;
  if (exception.layered) {
    return owned.map(
      (prop) =>
        `${head} is inside @layer, so it loses ${prop} to the unlayered sheet on ${describeEl(el)}`
    );
  }
  const important = owned.filter((prop) => exception.important?.has(prop));
  if (important.length > 0) {
    return important.map(
      (prop) => `${head} sets ${prop} !important, which this guard does not weigh`
    );
  }
  return owned.flatMap((prop) =>
    sheet
      .filter((rule) => rule.decls.has(prop))
      .flatMap((rule) => {
        const theirs = specificityAt(el, rule.selector);
        if (!theirs) return [];
        const order = compareSpecificity(mine, theirs);
        const wins = order > 0 || (order === 0 && (at.get(exception) ?? 0) > (at.get(rule) ?? 0));
        return wins
          ? []
          : [
              `${exception.module}: ${exception.selector} (${mine.join(',')}) loses ${prop} to ` +
                `${rule.selector} (${theirs.join(',')}) on ${describeEl(el)}`
            ];
      })
  );
}

/** Cascade exceptions no rendered element matched. */
function staleExceptions(cascade: Cascade): string[] {
  return cascade.rules
    .filter((rule) => isCascadeException(rule) && !cascade.matched.has(rule))
    .map((rule) => `stale cascade exception: ${rule.module}: ${rule.selector}`);
}

/** Everything one rendered state breaks, or nothing. */
function findings(
  root: Element,
  expect: Readonly<Record<string, string>>,
  fills: number,
  cascade: Cascade
): string[] {
  const actions = shownActions(root);
  const found = [
    ...cascadeFindings(actions, cascade),
    ...inventory(root, expect),
    ...kindFindings(actions)
  ];
  const filled = actions.filter((el) => el.classList.contains('action-fill'));
  if (filled.length > fills) {
    found.push(`${filled.length} fills, at most ${fills}: ${filled.map(describeEl).join('; ')}`);
  }
  return found;
}

/** A draft's composer, with `#send` and the attach pill re-ranked by hand. */
function forcedDraft(t: TestContext, classes: string): Element {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()]));
  h.newDraft(p);
  const root = p.window.document.querySelector('#chat');
  assert.ok(root);
  for (const el of root.querySelectorAll('#send, #wattach .fpill'))
    el.classList.add(...classes.split(' '));
  return root;
}

/** The one composer rule in `css`, its innermost block carrying a cascade exception. */
function exceptionRule(css: string): Rule {
  const open = css.lastIndexOf('{') + 1;
  const [found] = rulesOf(
    'composer',
    `${css.slice(0, open)} /* action-exception cascade: a fixture */${css.slice(open)}`
  );
  assert.ok(found, `fixture: no rule in ${css}`);
  return found;
}

/** One state of the question row, rendered. */
function questionState(t: TestContext, name: string): Element {
  const state = ROWS.find((row) => row.surface === 'question')?.states.find((s) => s.name === name);
  assert.ok(state, `fixture: no question state ${name}`);
  return state.render(t).root;
}

describe('action buttons, rendered', () => {
  it('names every cascade exception by its kind and a reason', () => {
    const malformed = panel.rules.filter((rule) => exceptionOf(rule) === 'malformed');
    assert.deepEqual(
      malformed.map((rule) => `${rule.module}: ${rule.selector}`),
      []
    );
  });

  for (const row of ROWS) {
    describe(row.surface, () => {
      it('maps every hook in at least one state', () => {
        const mapped = new Set(row.states.flatMap((state) => Object.keys(state.expect)));
        assert.deepEqual(
          row.hooks.filter((hook) => !mapped.has(hook)),
          []
        );
      });

      for (const state of row.states) {
        it(state.name, (t) => {
          statesRan++;
          const { root } = state.render(t);
          assert.deepEqual(findings(root, state.expect, state.fills ?? 1, panel), []);
        });
      }
    });
  }

  describe('the guard bites', () => {
    it('on a surface rule painting an action button', (t) => {
      const found = findings(forcedDraft(t, 'action-fill'), {}, 2, cascadeOf(panel.rules));
      assert.ok(
        // The attach pill: out of scope, so its surface rules paint it for good.
        found.some((line) => line.startsWith('composer: #composer .compose-selectors .fpill sets')),
        found.join('\n')
      );
    });

    it('on two fills, two kinds, and a hook wearing the wrong rank', (t) => {
      const found = findings(
        forcedDraft(t, 'action-fill action-line'),
        { '#send': 'action-text' },
        1,
        cascadeOf(panel.rules)
      );
      assert.ok(
        found.some((line) => line.startsWith('2 fills, at most 1')),
        found.join('\n')
      );
      assert.ok(
        found.some((line) => line.startsWith('2 kinds on <button')),
        found.join('\n')
      );
      assert.ok(
        found.some((line) =>
          line.startsWith('#send: has "action-fill action-line", wants "action-text"')
        ),
        found.join('\n')
      );
    });

    it('on any match of a hook wearing the wrong rank, not only the first', (t) => {
      const root = forcedDraft(t, 'action-line');
      const matches = [...root.querySelectorAll('#send, #wattach .fpill')];
      assert.ok(matches.length >= 2, 'fixture: #send and an attach pill');
      matches.at(-1)?.classList.replace('action-line', 'action-fill');
      const found = findings(
        root,
        { '#send, #wattach .fpill': 'action-line' },
        2,
        cascadeOf(panel.rules)
      );
      assert.ok(
        found.some((line) => line.startsWith('#send, #wattach .fpill: has "action-fill"')),
        found.join('\n')
      );
    });

    it('on a tone without action-line', (t) => {
      const found = findings(
        forcedDraft(t, 'action-fill action-danger'),
        {},
        2,
        cascadeOf(panel.rules)
      );
      assert.ok(
        found.some((line) => line.startsWith('action-danger without action-line on <button')),
        found.join('\n')
      );
    });

    it('on a removed cascade exception', (t) => {
      const without = panel.rules.map((rule) =>
        rule.module === 'composer' && rule.selector === '.cta.cur:not(:focus-visible)'
          ? { module: rule.module, selector: rule.selector, decls: rule.decls }
          : rule
      );
      const found = findings(questionState(t, 'option chosen'), {}, 1, cascadeOf(without));
      assert.ok(
        found.some((line) =>
          line.startsWith('composer: .cta.cur:not(:focus-visible) sets box-shadow')
        ),
        found.join('\n')
      );
    });

    it('on a cascade exception the sheet outranks', (t) => {
      // As specific as the sheet's disabled rule and earlier, so it loses.
      const [losing] = rulesOf(
        'composer',
        '.cta:disabled { /* action-exception cascade: a fixture */ opacity: 1; }'
      );
      assert.ok(losing);
      const sheetAt = panel.rules.findIndex((rule) => rule.module === SHEET);
      const rules = [...panel.rules.slice(0, sheetAt), losing, ...panel.rules.slice(sheetAt)];
      const found = findings(questionState(t, 'sent and awaiting'), {}, 1, cascadeOf(rules));
      assert.ok(
        found.some((line) =>
          line.startsWith(
            'composer: .cta:disabled (0,2,0) loses opacity to ' +
              '.action-fill:is(:disabled, [aria-disabled="true"]) (0,2,0)'
          )
        ),
        found.join('\n')
      );
    });

    it('on a cascade exception placed after the sheet that ties it, with no finding', (t) => {
      // The earlier bite's rule, moved past the sheet: a tie it now wins.
      const found = findings(
        questionState(t, 'sent and awaiting'),
        {},
        1,
        cascadeOf([...panel.rules, exceptionRule('.cta:disabled { opacity: 1; }')])
      );
      assert.deepEqual(
        found.filter((line) => line.includes('.cta:disabled')),
        []
      );
    });

    for (const [name, css, before, loses] of [
      [
        // As specific as `.action-fill` and earlier, so it loses the side it names.
        'through a logical border shorthand',
        '.cta { border-inline-color: red; }',
        true,
        'composer: .cta (0,1,0) loses border-left-color to .action-fill (0,1,0)'
      ],
      [
        'inside @layer',
        '@layer fixture { #ask .cta.cur { color: red; } }',
        false,
        'composer: #ask .cta.cur is inside @layer, so it loses color to the unlayered sheet'
      ],
      [
        'carrying !important',
        '#ask .cta.cur { color: red !important; }',
        false,
        'composer: #ask .cta.cur sets color !important, which this guard does not weigh'
      ]
    ] as const) {
      it(`on a cascade exception ${name}`, (t) => {
        const fixture = exceptionRule(css);
        const sheetAt = before
          ? panel.rules.findIndex((rule) => rule.module === SHEET)
          : panel.rules.length;
        const rules = [...panel.rules.slice(0, sheetAt), fixture, ...panel.rules.slice(sheetAt)];
        const found = findings(questionState(t, 'option chosen'), {}, 1, cascadeOf(rules));
        assert.ok(
          found.some((line) => line.startsWith(loses)),
          found.join('\n')
        );
      });
    }

    for (const [name, selector] of [
      ['at rest, through :not(:hover)', '.cta:not(:hover)'],
      ['in interaction, through :not(:not(:focus-visible))', '.cta:not(:not(:focus-visible))']
    ] as const) {
      it(`on a surface rule painting an action button ${name}`, (t) => {
        const [painting] = rulesOf('composer', `${selector} { color: red; }`);
        assert.ok(painting);
        const found = findings(
          questionState(t, 'resting'),
          {},
          1,
          cascadeOf([...panel.rules, painting])
        );
        assert.ok(
          found.some((line) => line.startsWith(`composer: ${selector} sets color`)),
          found.join('\n')
        );
      });
    }

    it('on a cascade exception no state renders', (t) => {
      const [nowhere] = rulesOf(
        'composer',
        '.no-such-button { /* action-exception cascade: a fixture */ color: red; }'
      );
      assert.ok(nowhere);
      const cascade = cascadeOf([...panel.rules, nowhere]);
      findings(questionState(t, 'resting'), {}, 1, cascade);
      assert.deepEqual(
        staleExceptions(cascade).filter((line) => line.includes('.no-such-button')),
        ['stale cascade exception: composer: .no-such-button']
      );
    });
  });

  describe('specificity', () => {
    for (const [selector, want] of [
      ['.action-line:is(:disabled, [aria-disabled="true"])', [0, 2, 0]],
      ['.action-line:hover:not(:disabled, [aria-disabled="true"])', [0, 3, 0]],
      ['button.away:disabled', [0, 2, 1]],
      ['.routine-edit[data-result="saved"]', [0, 2, 0]],
      ['#bottomdrawer .x:where(.a, #b) > li::before', [1, 1, 2]]
    ] as const) {
      it(selector, () => assert.deepEqual(specificity(selector), want));
    }
  });

  after(() => {
    // An exception is stale only when no state matched it, so a run filtered
    // by name or `--test-only` cannot say.
    if (statesRan < stateCount) return;
    assert.deepEqual(staleExceptions(panel), []);
  });
});
