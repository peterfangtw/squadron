import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exceptionOf, panelRules, rulesOf, sheetOwned, type Rule } from './stylesheet_rules';

/**
 * The action-button sheet, read as text: who may spend the button tokens, what
 * the sheet itself paints with, and the token exceptions. What a rendered
 * button is actually painted by is `action_buttons_rendered.test.ts`.
 */

const SHEET = 'action_buttons';

/**
 * Modules allowed to paint buttons of their own with `--av-btn-*`. Empty since
 * every surface migrated (`TASK_done_action_buttons.md` Step 3): a rule
 * that must spend a token outside the sheet carries a token exception. A
 * module listed here that spends no token fails as stale.
 */
const UNMIGRATED = new Set<string>([]);

const HOVER = ':hover:not(:disabled, [aria-disabled="true"])';
const KINDS = ['fill', 'line', 'text'];
const TONES = ['danger', 'warn', 'queue'];
/** Locked in on a hollow button, chosen or open; a solid one keeps its fill. */
const LOCKED = '.action-line:is([aria-pressed="true"], [aria-expanded="true"])';
/** The mark a chosen button gains. An open one never does. */
const CHECK = ':is(.action-fill, .action-line)[aria-pressed="true"]::before';
const EXPECTED_SELECTORS = [
  ...KINDS.flatMap((kind) => [
    `.action-${kind}`,
    `.action-${kind}${HOVER}`,
    `.action-${kind}:is(:disabled, [aria-disabled="true"])`,
    `.action-${kind}:focus-visible`
  ]),
  // A tone has no hover of its own: the kind's layer takes the tone's colour.
  ...TONES.map((tone) => `.action-line.action-${tone}`),
  LOCKED,
  CHECK
];

/** Border colours the sheet may draw with, besides `transparent`. */
const BORDER_TOKENS = new Set([
  '--av-btn-border',
  '--av-btn-outline',
  '--av-red',
  '--av-orange',
  '--av-warn-border'
]);

/**
 * A declaration reads a button token, a custom property's included: one that
 * relays `--av-btn-*` to a later `var()` spends it as surely. A definition of
 * `--av-btn-*` itself is `defines`'s.
 */
const spends = (rule: Rule): boolean =>
  [...rule.decls].some(
    ([prop, value]) => !prop.startsWith('--av-btn-') && value.includes('--av-btn-')
  );

const defines = (rule: Rule): boolean =>
  [...rule.decls.keys()].some((p) => p.startsWith('--av-btn-'));

/** base.ts's token blocks: the default layer and each preset. */
const definitionBlock = (rule: Rule): boolean =>
  rule.module === 'base' && /^(?::root|body\[data-theme="[\w-]+"\])$/.test(rule.selector);

const where = (rule: Rule): string => `${rule.module}: ${rule.selector}`;

/** Guards (a), (f) and (g): every way a token can be spent where it should not. */
function tokenFindings(rules: readonly Rule[], unmigrated: ReadonlySet<string>): string[] {
  const findings: string[] = [];
  const spending = new Set<string>();
  for (const rule of rules) {
    const exception = exceptionOf(rule);
    if (exception === 'malformed')
      findings.push(`exception without a kind or reason: ${where(rule)}`);
    const token =
      exception !== undefined && exception !== 'malformed' && exception.kind === 'token';
    if (token && !spends(rule)) findings.push(`stale token exception: ${where(rule)}`);
    if (definitionBlock(rule)) continue;
    if (defines(rule))
      findings.push(`--av-btn-* defined outside base.ts's token blocks: ${where(rule)}`);
    if (!spends(rule) || rule.module === SHEET || token) continue;
    if (unmigrated.has(rule.module)) spending.add(rule.module);
    else findings.push(`--av-btn-* spent outside the sheet: ${where(rule)}`);
  }
  for (const module of unmigrated) {
    if (!spending.has(module)) findings.push(`stale UNMIGRATED entry: ${module}`);
  }
  return findings;
}

const vars = (value: string): string[] =>
  [...value.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? '');

describe('the action-button sheet', () => {
  const rules = panelRules();
  const sheet = rules.filter((rule) => rule.module === SHEET);

  it('reads the whole panel stylesheet', () => {
    // 1,997 measured 2026-12-22; the floor catches a parser that stops early.
    assert.ok(rules.length >= 1500, `only ${rules.length} rules parsed`);
  });

  it('spends --av-btn-* only in the sheet, a token block, an exception or UNMIGRATED', () => {
    assert.deepEqual(tokenFindings(rules, UNMIGRATED), []);
  });

  it('borders with button, transparent or status colours only', () => {
    const wrong = sheet.flatMap((rule) =>
      [...rule.decls]
        .filter(([prop]) => /^border-\w+-color$/.test(prop))
        .filter(([, value]) => {
          const used = vars(value);
          return used.length === 0
            ? !/\btransparent\b/.test(value)
            : used.some(
                (v) => !BORDER_TOKENS.has(v) && !(rule.selector === LOCKED && v === '--av-focus')
              );
        })
        .map(([prop, value]) => `${rule.selector} ${prop}: ${value}`)
    );
    assert.deepEqual(wrong, []);
  });

  it('holds exactly its rules: three kinds by four states, three tones, locked in and its mark', () => {
    assert.deepEqual(sheet.map((rule) => rule.selector).sort(), [...EXPECTED_SELECTORS].sort());
  });

  const ruleAt = (selector: string): Rule => {
    const rule = sheet.find((r) => r.selector === selector);
    assert.ok(rule, `no sheet rule ${selector}`);
    return rule;
  };

  it('hovers with an 8% layer of the text colour, over whatever fill it rests on', () => {
    for (const kind of KINDS) {
      const hover = ruleAt(`.action-${kind}${HOVER}`);
      assert.match(
        hover.decls.get('background-image') ?? '',
        /^linear-gradient\(color-mix\(in srgb, currentColor 8%, transparent\) 0 0\)$/,
        kind
      );
      assert.equal(hover.decls.has('background-color'), false, `${kind} hover repaints the fill`);
      assert.equal(hover.decls.has('filter'), false, `${kind} hover filters`);
    }
  });

  it('focuses with an inset ring that takes no room, never an outline', () => {
    for (const kind of KINDS) {
      const focus = ruleAt(`.action-${kind}:focus-visible`);
      assert.equal(focus.decls.get('outline-style'), 'none', kind);
      assert.equal(
        focus.decls.get('box-shadow'),
        'inset 0 0 0 2px var(--av-focus), inset 0 0 0 3px var(--av-bg)',
        kind
      );
      assert.equal(focus.decls.has('outline-offset'), false, `${kind} offsets an outline`);
    }
  });

  it('locks a hollow button in by an accent tone, never a ring', () => {
    const locked = ruleAt(LOCKED);
    assert.deepEqual(Object.fromEntries(locked.decls), {
      'background-color': 'color-mix(in srgb, var(--av-focus) 20%, transparent)',
      ...Object.fromEntries(
        ['top', 'right', 'bottom', 'left'].map((side) => [
          `border-${side}-color`,
          'color-mix(in srgb, var(--av-focus) 45%, var(--av-btn-outline))'
        ])
      ),
      color: 'color-mix(in srgb, var(--av-focus) 40%, var(--av-fg))'
    });
  });

  it('marks a chosen button with a check a screen reader does not read', () => {
    // aria-pressed already says it, so the mark's alternative text is empty.
    assert.equal(ruleAt(CHECK).decls.get('content'), '"✓" / ""');
  });

  it('sets no property a surface owns', () => {
    // The mark is the sheet's own box, so its size and margin are too.
    const surface = sheet
      .filter((rule) => rule.selector !== CHECK)
      .flatMap((rule) =>
        [...rule.decls.keys()]
          .filter((prop) => !sheetOwned(prop))
          .map((prop) => `${rule.selector} ${prop}`)
      );
    assert.deepEqual(surface, []);
  });
});

describe('the token guard bites', () => {
  const rules = panelRules();
  const swap = (pick: (rule: Rule) => boolean, change: (rule: Rule) => Rule): Rule[] =>
    rules.map((rule) => (pick(rule) ? change(rule) : rule));
  const lightboxClose = (rule: Rule): boolean =>
    rule.module === 'lightbox' && rule.selector === '.lmodal .close';

  it('on a removed token exception', () => {
    const without = swap(lightboxClose, ({ exception: _gone, ...rule }) => rule);
    assert.deepEqual(tokenFindings(without, UNMIGRATED), [
      '--av-btn-* spent outside the sheet: lightbox: .lmodal .close'
    ]);
  });

  it('on a token exception over a rule that spends none', () => {
    const stale = swap(
      (rule) => rule.module === 'lightbox' && rule.selector === '.lmodal .caption',
      (rule) => ({ ...rule, exception: 'token: nothing to excuse' })
    );
    assert.deepEqual(tokenFindings(stale, UNMIGRATED), [
      'stale token exception: lightbox: .lmodal .caption'
    ]);
  });

  it('on an exception with no kind or no reason', () => {
    for (const exception of ['the lightbox close', 'token:']) {
      const bad = swap(lightboxClose, (rule) => ({ ...rule, exception }));
      assert.ok(
        tokenFindings(bad, UNMIGRATED).includes(
          'exception without a kind or reason: lightbox: .lmodal .close'
        ),
        exception
      );
    }
  });

  it('on a token spent by a module not on UNMIGRATED', () => {
    const painted = [
      ...rules,
      ...rulesOf('mascot', '.perch button { background: var(--av-btn-bg); }')
    ];
    assert.deepEqual(tokenFindings(painted, UNMIGRATED), [
      '--av-btn-* spent outside the sheet: mascot: .perch button'
    ]);
  });

  it('on a token relayed through a custom property', () => {
    const relayed = [
      ...rules,
      ...rulesOf(
        'mascot',
        '.perch { --x: var(--av-btn-bg); } .perch button { background: var(--x); }'
      )
    ];
    assert.deepEqual(tokenFindings(relayed, UNMIGRATED), [
      '--av-btn-* spent outside the sheet: mascot: .perch'
    ]);
  });

  it('on a stale UNMIGRATED entry', () => {
    assert.deepEqual(tokenFindings(rules, new Set([...UNMIGRATED, 'mascot'])), [
      'stale UNMIGRATED entry: mascot'
    ]);
  });
});
