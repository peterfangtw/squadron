import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { panelStylesheet } from '../../ui/document';

/**
 * No coloured stripe down one edge of a control or a box. A selected option
 * underlined on its bottom edge, a current row with a bar down its left, a
 * callout card with a thick left border: the panel states selection and
 * emphasis with a fill, a ring, a mark or a word instead.
 *
 * The stylesheet is read rather than the paint, so a stripe is caught whatever
 * spelling drew it:
 *
 * - **a one-sided border** (`border-left`, `-width`, `-color`, logical sides)
 *   2px or wider, or in an accent colour at any width. Neutral 1px hairlines
 *   between rows are dividers and pass. A CSS triangle passes: a rule with
 *   `width: 0`, or one whose subject carries a class some such rule gives it.
 * - **a one-sided inset shadow**: an `inset` layer with no blur or spread and
 *   one offset, 2px or more or in an accent colour. The 1px `--av-rim` top
 *   light on raised boxes passes.
 * - **a pseudo-element bar**: an absolutely positioned `::before`/`::after`
 *   2–4px wide or tall with a background.
 *
 * Every at-rule body is read as active. A stripe that is the right design goes
 * in ALLOWED with its reason; an entry nothing matches any more fails, so the
 * list cannot outlive what it excuses.
 */
const ALLOWED: Record<string, string> = {
  // Chat rails: a line beside text, not a control or a box. Colour says who spoke.
  '#prompt-bar .tag': 'chat rail: the pinned prompt wears its turn’s rail',
  '#prompt-bar.past .tag': 'chat rail: an earlier prompt',
  '.turn.user .body': 'chat rail: your turn',
  '.turn.user.peer .body': 'chat rail: a peer’s message',
  '.turn.wait .body': 'chat rail: a wait converging',
  '.turn.cli .body': 'chat rail: a turn the CLI wrote',
  '.tool .out': 'chat rail: tool output under its call',
  '.tool.failed .out': 'chat rail: failed tool output',
  '.outbox': 'chat rail: queued messages',
  '.prose[data-prose="rich"] blockquote::before': 'markdown blockquote bar, composer',
  '.body blockquote::before': 'markdown blockquote bar, chat',
  // Tabs: an underline is how a tab reads as the one in front.
  '.board-view': 'tab: Sessions/Tickets switcher, its underline slot',
  '.board-view.on': 'tab: the view in front',
  // Workflow editor: column headings and their warnings are not controls or cards.
  '#wfcanvas .wchd': 'workflow canvas column heading rule',
  '#wfcanvas .wchd.armed': 'workflow canvas: the column the run starts from',
  '#wfcanvas .wcwhy': 'workflow canvas warning line',
  // Card status: kept for now; a candidate for a redesign without the line.
  ':is(.card.warm-on, .card.warming) .foot::after':
    'Warm strip along a warm card’s footer, animated during a ping'
};

const SIDES =
  /^border-(left|right|top|bottom|inline-start|inline-end|block-start|block-end)(-width|-color)?$/;
const ACCENT =
  /var\(--av-(blue|focus|orange|red|purple|green|yellow|warn[\w-]*|accent[\w-]*)\)|currentColor/i;
const PX = /(-?\d*\.?\d+)px/g;

type Rule = { selector: string; decls: Map<string, string> };
type Finding = { selector: string; why: string };

describe('one-sided accents', () => {
  const rules = parse(panelStylesheet());
  const triangles = new Set(
    rules.filter((r) => r.decls.get('width') === '0').flatMap((r) => subjectClasses(r.selector))
  );
  const findings = rules.flatMap((r) => stripes(r, triangles));

  it('draws no one-sided stripe outside the allowlist', () => {
    const banned = findings.filter((f) => !(f.selector in ALLOWED));
    assert.deepEqual(
      banned.map((f) => `${f.selector} — ${f.why}`),
      [],
      'A one-sided stripe on a control or a box. State it with a fill, ring, mark or word, ' +
        'or add the selector to ALLOWED with the reason it is the right design.'
    );
  });

  it('allows nothing that no longer draws a stripe', () => {
    const seen = new Set(findings.map((f) => f.selector));
    assert.deepEqual(
      Object.keys(ALLOWED).filter((s) => !seen.has(s)),
      []
    );
  });
});

function stripes(rule: Rule, triangles: Set<string>): Finding[] {
  const out: Finding[] = [];
  const say = (why: string): void => void out.push({ selector: rule.selector, why });
  const { decls } = rule;
  const triangle =
    decls.get('width') === '0' || subjectClasses(rule.selector).some((c) => triangles.has(c));
  for (const [prop, value] of decls) {
    if (SIDES.test(prop) && !triangle && sideStripe(prop, value)) say(`${prop}: ${value}`);
    if (prop === 'box-shadow' && splitTop(value, ',').some(insetStripe)) say(`${prop}: ${value}`);
  }
  if (/::(before|after)/.test(rule.selector) && pseudoBar(decls))
    say('a 2–4px absolutely positioned bar');
  return out;
}

/** Classes on the selector's last compound: the element the rule paints. */
function subjectClasses(selector: string): string[] {
  const subject = selector.split(/[\s>+~]+/).pop() ?? '';
  return subject.match(/\.[\w-]+/g) ?? [];
}

function sideStripe(prop: string, value: string): boolean {
  if (ACCENT.test(value)) return !/^(none|0)\b/.test(value);
  if (prop.endsWith('-color')) return false;
  const width = Number([...value.matchAll(PX)][0]?.[1] ?? 0);
  return width >= 2;
}

function insetStripe(layer: string): boolean {
  if (!/\binset\b/.test(layer)) return false;
  const lengths = layer
    .replace(/\binset\b/, '')
    .trim()
    .split(/\s+/)
    .filter((t) => /^-?\d*\.?\d+(px)?$/.test(t))
    .map((t) => Math.abs(parseFloat(t)));
  const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
  if (blur !== 0 || spread !== 0 || (x === 0) === (y === 0)) return false;
  return Math.max(x, y) >= 2 || ACCENT.test(layer);
}

function pseudoBar(decls: Map<string, string>): boolean {
  if (decls.get('position') !== 'absolute') return false;
  const background = decls.get('background') ?? decls.get('background-color');
  if (!background || background === 'none' || background === 'transparent') return false;
  const thin = (v: string | undefined): boolean => /^[2-4]px$/.test(v ?? '');
  return thin(decls.get('width')) || thin(decls.get('height'));
}

/** Split on a separator at bracket depth zero: `color-mix(…, …)` is one value. */
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let part = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === sep && depth === 0) {
      out.push(part);
      part = '';
    } else part += ch;
  }
  out.push(part);
  return out.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** One entry per selector, every at-rule body walked into. */
function parse(css: string): Rule[] {
  const out: Rule[] = [];
  const walk = (text: string): void => {
    let prelude = '';
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '{') {
        prelude += text[i];
        continue;
      }
      let depth = 0;
      let end = i;
      for (; end < text.length; end++) {
        if (text[end] === '{') depth++;
        else if (text[end] === '}' && --depth === 0) break;
      }
      const head = prelude.trim();
      const body = text.slice(i + 1, end);
      if (head.startsWith('@')) walk(body);
      else {
        const decls = new Map<string, string>();
        for (const one of splitTop(body, ';')) {
          const at = one.indexOf(':');
          if (at > 0) decls.set(one.slice(0, at).trim(), one.slice(at + 1).trim());
        }
        for (const selector of splitTop(head, ',')) out.push({ selector, decls });
      }
      prelude = '';
      i = end;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return out;
}
