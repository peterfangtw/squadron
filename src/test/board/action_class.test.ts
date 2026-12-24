import * as assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { JSDOM } from 'jsdom';
import * as actionTokens from '../../../scripts/action_tokens.cjs';
import { ACTION_TOKENS, actionClass, type ActionSpec } from '../../ui/action_class';
import { action, setAction, setLocked } from '../../webview/kit';
import { longhands, rulesOf } from './stylesheet_rules';

/** kit's builders read the global `document`, as they do in the bundle. */
function withDocument(t: TestContext): Document {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
  t.after(() => {
    dom.window.close();
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  return dom.window.document;
}

describe('actionClass', () => {
  it('spells each spec as its kind, then its tone', () => {
    const specs: [ActionSpec, string][] = [
      [{ kind: 'fill', tone: 'none' }, 'action-fill'],
      [{ kind: 'text', tone: 'none' }, 'action-text'],
      [{ kind: 'line', tone: 'none' }, 'action-line'],
      [{ kind: 'line', tone: 'danger' }, 'action-line action-danger'],
      [{ kind: 'line', tone: 'warn' }, 'action-line action-warn'],
      [{ kind: 'line', tone: 'queue' }, 'action-line action-queue']
    ];
    for (const [spec, classes] of specs) assert.equal(actionClass(spec), classes);
  });

  it('closes ACTION_TOKENS over exactly the six names', () => {
    assert.deepEqual([...ACTION_TOKENS].sort(), [
      'action-danger',
      'action-fill',
      'action-line',
      'action-queue',
      'action-text',
      'action-warn'
    ]);
  });
});

describe('ACTION_TOKEN_RE', () => {
  const re = actionTokens.ACTION_TOKEN_RE;

  it('finds every token, in a class string and in a selector', () => {
    for (const token of ACTION_TOKENS) {
      assert.ok(re.test(token), token);
      assert.ok(re.test(`cta ${token}`), `in a class string: ${token}`);
      assert.ok(re.test(`.${token}:hover`), `in a selector: ${token}`);
    }
  });

  it('finds nothing that is not a token', () => {
    for (const near of [
      'action-x',
      'action-fills',
      'my-action-fill',
      'action_fill',
      'action-',
      'fill'
    ]) {
      assert.equal(re.test(near), false, near);
    }
  });

  it('names exactly the ACTION_TOKENS alternatives', () => {
    const alternatives = /action-\(\?:([^)]*)\)/.exec(re.source)?.[1]?.split('|');
    assert.deepEqual(alternatives?.map((a) => `action-${a}`).sort(), [...ACTION_TOKENS].sort());
  });
});

describe('action and setAction', () => {
  it('builds a type="button" carrying the spec and the label', (t) => {
    const doc = withDocument(t);
    const button = action({ kind: 'line', tone: 'danger' }, 'Remove');
    assert.equal(button.type, 'button');
    assert.equal(button.className, 'action-line action-danger');
    assert.equal(button.textContent, 'Remove');
    const icon = doc.createElement('span');
    assert.equal(action({ kind: 'fill', tone: 'none' }, icon).firstChild, icon);
  });

  it('replaces only the action tokens, keeping every foreign class', (t) => {
    const doc = withDocument(t);
    const button = doc.createElement('button');
    button.className = 'compose-send action-fill action-x hook';
    setAction(button, { kind: 'line', tone: 'queue' });
    assert.deepEqual([...button.classList].sort(), [
      'action-line',
      'action-queue',
      'action-x',
      'compose-send',
      'hook'
    ]);
    setAction(button, { kind: 'fill', tone: 'none' });
    assert.deepEqual([...button.classList].sort(), [
      'action-fill',
      'action-x',
      'compose-send',
      'hook'
    ]);
  });
});

describe('rulesOf', () => {
  const fixture = /* css */ `
    /* a comment outside any rule */
    .a { font: inherit; color: red; }
    @container board (width < 400px) {
      .b:hover { background: none; /* action-exception cascade: the chosen ring */ }
    }
    @keyframes spin { from { opacity: 0 } to { opacity: 1 } }
    .c, .d { border: 1px solid var(--x); content: "{;}"; }
  `;

  it('reads exceptions, descends into conditions and skips keyframes', () => {
    const rules = rulesOf('fixture', fixture);
    assert.deepEqual(
      rules.map((r) => r.selector),
      ['.a', '.b:hover', '.c, .d']
    );
    assert.ok(rules.every((r) => r.module === 'fixture'));
    assert.equal(rules[0]?.exception, undefined);
    assert.equal(rules[1]?.exception, 'cascade: the chosen ring');
  });

  it('expands shorthands into their longhands', () => {
    const [a, , c] = rulesOf('fixture', fixture);
    assert.deepEqual([...(a?.decls.keys() ?? [])].sort(), [...longhands('font'), 'color'].sort());
    assert.equal(a?.decls.get('font-family'), 'inherit');
    assert.equal(c?.decls.get('border-left-color'), '1px solid var(--x)');
    assert.equal(c?.decls.get('content'), '"{;}"');
    assert.deepEqual(longhands('border-radius'), ['border-radius']);
  });
});

describe('setLocked', () => {
  it('says chosen as pressed and open as expanded, on and off', (t) => {
    withDocument(t);
    const button = action({ kind: 'line', tone: 'none' }, 'Deny…');
    setLocked(button, 'chosen', true);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(button.hasAttribute('aria-expanded'), false);
    setLocked(button, 'chosen', false);
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    setLocked(button, 'open', true);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    setLocked(button, 'open', false);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
  });
});
