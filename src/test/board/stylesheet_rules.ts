/**
 * The panel's stylesheet as rules that keep the module they came from, for the
 * action-button guards (`action_buttons_sheet.test.ts`,
 * `action_buttons_rendered.test.ts`). Registers no test.
 *
 * A text parse rather than jsdom's CSSOM, which drops comments (the
 * `action-exception` marks live in them) and keeps shorthands whole, so a
 * `font: inherit` would hide the `font-family` it sets (both seen
 * 2026-12-22). `containment.test.ts` keeps a parser of its own, fitted to its
 * one question.
 *
 * Limits, stated so a green is not read as more:
 *
 * - every at-rule's condition is taken as true; `@keyframes`, `@font-face`
 *   and other non-conditional blocks are skipped; CSS nesting is refused
 *   rather than guessed at;
 * - a rule inside `@layer` is marked `layered` and an `!important`
 *   declaration is listed in `important`, but neither is weighed: the
 *   rendered guard counts a cascade exception carrying either as a loss;
 * - logical border properties resolve as in `horizontal-tb`, `ltr` (inline
 *   start is left, block start is top), and a shorthand `SHORTHANDS` does not
 *   name is its own longhand, so it collides with nothing.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { panelStylesheet } from '../../ui/document';

export type Rule = {
  module: string;
  selector: string;
  decls: Map<string, string>;
  exception?: string;
  /** Inside an `@layer` block, so the unlayered sheet beats it at any specificity. */
  layered?: true;
  /** The longhands an `!important` declaration set. */
  important?: Set<string>;
};

/** At-rules whose block holds style rules. Any other block is skipped whole. */
const CONDITIONS = ['@container', '@media', '@supports', '@layer'];

const SIDES = ['top', 'right', 'bottom', 'left'];
const BORDER_PARTS = ['width', 'style', 'color'];
/** Logical sides as physical ones, in `horizontal-tb`, `ltr`. */
const LOGICAL: Record<string, string[]> = {
  'inline-start': ['left'],
  'inline-end': ['right'],
  'block-start': ['top'],
  'block-end': ['bottom'],
  inline: ['left', 'right'],
  block: ['top', 'bottom']
};
const sideParts = (sides: readonly string[], parts: readonly string[]): string[] =>
  sides.flatMap((side) => parts.map((part) => `border-${side}-${part}`));

/**
 * The shorthands an action button's owners can collide through, expanded on
 * both sides of the guard. Any other property is its own longhand.
 */
const SHORTHANDS: Record<string, string[]> = {
  font: ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'font-variant'],
  background: [
    'background-color',
    'background-image',
    'background-position-x',
    'background-position-y',
    'background-size',
    'background-repeat',
    'background-attachment',
    'background-origin',
    'background-clip'
  ],
  border: SIDES.flatMap((side) => BORDER_PARTS.map((part) => `border-${side}-${part}`)),
  ...Object.fromEntries(
    SIDES.map((side) => [`border-${side}`, BORDER_PARTS.map((part) => `border-${side}-${part}`)])
  ),
  ...Object.fromEntries(
    BORDER_PARTS.map((part) => [`border-${part}`, SIDES.map((side) => `border-${side}-${part}`)])
  ),
  'background-position': ['background-position-x', 'background-position-y'],
  ...Object.fromEntries(
    Object.entries(LOGICAL).flatMap(([logical, sides]) => [
      [`border-${logical}`, sideParts(sides, BORDER_PARTS)],
      ...BORDER_PARTS.map((part) => [`border-${logical}-${part}`, sideParts(sides, [part])])
    ])
  ),
  outline: ['outline-width', 'outline-style', 'outline-color']
};

const EXCEPTION = /\/\*\s*action-exception\b([\s\S]*?)\*\//;

/**
 * What only the sheet may set on an action button: every `background*`,
 * `color`, every `border*` but the radius, `filter`, `outline*`,
 * `box-shadow`, `opacity`, `cursor` and `font-family`. Everything else is
 * the surface's. Asked of longhands, so shorthands go through `longhands` first.
 */
export function sheetOwned(prop: string): boolean {
  if (prop.startsWith('border')) return !prop.includes('radius');
  return (
    prop.startsWith('background') ||
    prop.startsWith('outline') ||
    ['color', 'filter', 'box-shadow', 'opacity', 'cursor', 'font-family'].includes(prop)
  );
}

/**
 * A rule's `action-exception` read as its kind and reason, or `malformed` when
 * either is missing. Each guard judges only its own kind; a malformed one
 * fails both.
 */
export function exceptionOf(
  rule: Rule
): { kind: 'token' | 'cascade'; reason: string } | 'malformed' | undefined {
  if (rule.exception === undefined) return undefined;
  const parsed = /^(token|cascade):\s*(\S[\s\S]*)$/.exec(rule.exception);
  if (!parsed?.[1] || !parsed[2]) return 'malformed';
  return { kind: parsed[1] as 'token' | 'cascade', reason: parsed[2] };
}

export function longhands(prop: string): string[] {
  return SHORTHANDS[prop] ?? [prop];
}

/** One module's style rules, in source order. */
export function rulesOf(module: string, css: string): Rule[] {
  const rules: Rule[] = [];
  /** One entry per condition block this loop is inside: whether it is `@layer`. */
  const open: boolean[] = [];
  let i = 0;
  let prelude = '';
  while (i < css.length) {
    const ch = css[i];
    if (css.startsWith('/*', i)) {
      i = commentEnd(css, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = stringEnd(css, i);
      prelude += css.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '}') {
      // The close of a condition block this loop descended into.
      open.pop();
      prelude = '';
      i++;
      continue;
    }
    if (ch === ';') {
      // A statement at-rule (`@import`, `@layer a, b;`).
      prelude = '';
      i++;
      continue;
    }
    if (ch !== '{') {
      prelude += ch;
      i++;
      continue;
    }
    const head = prelude.trim().replace(/\s+/g, ' ');
    prelude = '';
    if (head.startsWith('@')) {
      const at = CONDITIONS.find(
        (name) => head === name || head.startsWith(name + ' ') || head.startsWith(name + '(')
      );
      if (at) {
        open.push(at === '@layer');
        i++;
        continue;
      }
      i = blockEnd(css, i);
      continue;
    }
    const end = blockEnd(css, i);
    const body = css.slice(i + 1, end - 1);
    rules.push(rule(module, head, body, open.includes(true)));
    i = end;
  }
  return rules;
}

/** Every module under `ui/css/`, in `panelStylesheet()` order. */
export function panelRules(): Rule[] {
  const sheet = panelStylesheet();
  const dir = path.join(__dirname, '..', '..', 'ui', 'css');
  const modules = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.js'))
    .map((file) => {
      const module = path.basename(file, '.js');
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- every css module, found by listing the directory, so a new one cannot be missed
      const css: unknown = (require(path.join(dir, file)) as { css?: unknown }).css;
      if (typeof css !== 'string') throw new Error(`ui/css/${module} exports no css string`);
      const at = sheet.indexOf(css);
      if (at < 0) throw new Error(`ui/css/${module} is not in panelStylesheet()`);
      return { module, css, at };
    })
    .sort((a, b) => a.at - b.at);
  const covered = modules.reduce((n, m) => n + m.css.length, 0) + modules.length - 1;
  if (covered !== sheet.length) {
    throw new Error('panelStylesheet() holds css that no ui/css module exports');
  }
  return modules.flatMap((m) => rulesOf(m.module, m.css));
}

/**
 * Whether `selector` would match `el` in any interaction state: each dynamic
 * pseudo-class is taken as true, and inside `:not()` as true and then as
 * false, matching if either reading does, so `.x:not(:hover)` matches at rest.
 * A branch drawing a pseudo-element matches no element at all.
 */
export function matchesAt(el: Element, selector: string): boolean {
  return splitTop(selector, ',').some((branch) => {
    if (/::|:(?:before|after|first-line|first-letter)(?![\w-])/.test(branch)) return false;
    return [':where(*)', ':not(*)'].some((negated) => {
      const live = settled(branch, negated);
      try {
        return el.matches(live);
      } catch (error) {
        throw new Error(`jsdom cannot match ${JSON.stringify(branch)}: ${String(error)}`);
      }
    });
  });
}

const DYNAMIC = /^:(?:hover|focus-visible|focus-within|focus|active)(?![\w-])/;

/**
 * `branch` with each dynamic pseudo-class made true (`:where(*)`), or, inside
 * a `:not()`, made `negated`.
 */
function settled(branch: string, negated: string): string {
  let out = '';
  const parens: boolean[] = [];
  for (let i = 0; i < branch.length;) {
    const rest = branch.slice(i);
    const dynamic = DYNAMIC.exec(rest);
    if (dynamic) {
      out += parens.includes(true) ? negated : ':where(*)';
      i += dynamic[0].length;
    } else if (/^:not\(/i.test(rest)) {
      parens.push(true);
      out += ':not(';
      i += 5;
    } else {
      const ch = branch[i] ?? '';
      if (ch === '(') parens.push(false);
      if (ch === ')') parens.pop();
      out += ch;
      i++;
    }
  }
  return out;
}

/** A selector's specificity as `[ids, classes, types]`, compared left to right. */
export type Specificity = readonly [number, number, number];

/**
 * The specificity `selector` applies to `el` with: its most specific branch
 * that `matchesAt` the element, or undefined when none does. Computed from
 * the selector text by Selectors 4: `:is()`, `:not()` and `:has()` count
 * their most specific argument, `:where()` counts nothing, every other
 * pseudo-class (dynamic ones included) counts as a class.
 */
export function specificityAt(el: Element, selector: string): Specificity | undefined {
  return splitTop(selector, ',')
    .filter((branch) => matchesAt(el, branch))
    .map(specificity)
    .reduce<Specificity | undefined>(
      (best, next) => (best === undefined || compareSpecificity(next, best) > 0 ? next : best),
      undefined
    );
}

/** Positive when `a` outranks `b`, zero on a tie. */
export function compareSpecificity(a: Specificity, b: Specificity): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** One branch's specificity (no top-level comma). */
export function specificity(branch: string): Specificity {
  let ids = 0;
  let classes = 0;
  let types = 0;
  const ident = (from: number): number => {
    let i = from;
    while (i < branch.length && /[\w\\-]/.test(branch[i] ?? '')) i += branch[i] === '\\' ? 2 : 1;
    return i;
  };
  for (let i = 0; i < branch.length;) {
    const ch = branch[i] ?? '';
    if (ch === '#') {
      ids++;
      i = ident(i + 1);
    } else if (ch === '.') {
      classes++;
      i = ident(i + 1);
    } else if (ch === '[') {
      classes++;
      i = closing(branch, i, '[', ']');
    } else if (ch === ':') {
      const element = branch[i + 1] === ':';
      const start = i + (element ? 2 : 1);
      const end = ident(start);
      const name = branch.slice(start, end).toLowerCase();
      const args =
        branch[end] === '(' ? branch.slice(end + 1, closing(branch, end, '(', ')') - 1) : undefined;
      i = args === undefined ? end : closing(branch, end, '(', ')');
      if (element || ['before', 'after', 'first-line', 'first-letter'].includes(name)) {
        types++;
      } else if (name === 'where') {
        // counts nothing
      } else if (args !== undefined && ['is', 'not', 'has', 'matches'].includes(name)) {
        const [a, b, c] = splitTop(args, ',')
          .map(specificity)
          .reduce((best, next) => (compareSpecificity(next, best) > 0 ? next : best), [0, 0, 0]);
        ids += a;
        classes += b;
        types += c;
      } else {
        classes++;
      }
    } else if (/[a-zA-Z_]/.test(ch)) {
      types++;
      i = ident(i);
    } else {
      // `*`, a combinator or whitespace.
      i++;
    }
  }
  return [ids, classes, types];
}

/** Neither it nor any ancestor is `[hidden]` or computes `display: none`. */
export function shown(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  for (let at: Element | null = el; at; at = at.parentElement) {
    if (at.hasAttribute('hidden')) return false;
    if (view?.getComputedStyle(at).display === 'none') return false;
  }
  return true;
}

function rule(module: string, selector: string, body: string, layered: boolean): Rule {
  const exception = EXCEPTION.exec(body)?.[1]?.trim();
  const decls = new Map<string, string>();
  const important = new Set<string>();
  const text = stripComments(body);
  if (splitTop(text, '{').length > 1) throw new Error(`nested rule inside ${selector}`);
  for (const decl of splitTop(text, ';')) {
    const colon = decl.indexOf(':');
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const value = decl
      .slice(colon + 1)
      .trim()
      .replace(/\s+/g, ' ');
    if (!prop) continue;
    for (const longhand of longhands(prop)) {
      decls.set(longhand, value);
      if (/!\s*important$/i.test(value)) important.add(longhand);
    }
  }
  return {
    module,
    selector,
    decls,
    ...(exception === undefined ? {} : { exception }),
    ...(layered ? { layered: true as const } : {}),
    ...(important.size > 0 ? { important } : {})
  };
}

/** Split at `sep` outside parentheses, brackets and strings. */
function splitTop(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      i = stringEnd(text, i) - 1;
    } else if (ch === '(' || ch === '[') {
      depth++;
    } else if (ch === ')' || ch === ']') {
      depth--;
    } else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter((part) => part !== '');
}

function stripComments(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    if (text.startsWith('/*', i)) {
      i = commentEnd(text, i);
    } else if (text[i] === '"' || text[i] === "'") {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end;
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

/** Index just past the `}` that closes the block opening at `open`. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length;) {
    if (css.startsWith('/*', i)) {
      i = commentEnd(css, i);
      continue;
    }
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      i = stringEnd(css, i);
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  throw new Error(`unclosed block at ${open}: ${css.slice(open, open + 60)}`);
}

/** Index just past the `close` matching the `open` at `at`, strings skipped. */
function closing(text: string, at: number, open: string, close: string): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") i = stringEnd(text, i) - 1;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return i + 1;
  }
  return text.length;
}

function commentEnd(css: string, at: number): number {
  const end = css.indexOf('*/', at + 2);
  return end < 0 ? css.length : end + 2;
}

function stringEnd(css: string, at: number): number {
  const quote = css[at];
  for (let i = at + 1; i < css.length; i++) {
    if (css[i] === '\\') i++;
    else if (css[i] === quote) return i + 1;
  }
  return css.length;
}
