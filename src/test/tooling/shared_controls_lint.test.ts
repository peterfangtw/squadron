import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ESLint, RuleTester } from 'eslint';
import { repoRoot } from '../helpers';

import * as controls from '../../../scripts/eslint-shared-controls.cjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

new RuleTester().run('shared-controls', controls, {
  valid: [
    `const html = '<div title="<select>">hello</div>';`,
    'const html = \'<input title="Enter type=number here">\';',
    "const html = '<!-- <select> -->';",
    "el('button'); document.createElement('input');",
    "const html = '<input type=radio><input type=text><input type=password>';"
  ],
  invalid: [
    {
      code: 'const html = \'<input title="a > b" type=number>\';',
      errors: [{ messageId: 'number' }]
    },
    {
      code: "const html = '<select/><select name=x>';",
      errors: [{ messageId: 'select' }, { messageId: 'select' }]
    },
    { code: "dom.el('select', 'picker');", errors: [{ messageId: 'select' }] }
  ]
});

it('requires shared controls in panel markup and DOM construction', async () => {
  const lint = new ESLint({ cwd: repoRoot() });
  const check = async (filePath: string, code: string, expected: string[]) => {
    const [result] = await lint.lintText(code, { filePath });
    assert.ok(result);
    const messages = result.messages.filter(
      (m) => m.fatal || m.ruleId === 'squadron/shared-controls'
    );
    assert.deepEqual(
      messages.map((m) => m.messageId ?? m.message),
      expected,
      code
    );
  };
  await check(
    'src/ui/document.ts',
    [
      "const a = '<SELECT disabled></SELECT>';",
      'const b = `<input id="${key}" TYPE = "number"><textarea></textarea>`;',
      "const c = '<input type=time><input type=search>';"
    ].join('\n'),
    ['select', 'number', 'textarea', 'time', 'search']
  );
  await check(
    'src/webview/composer.ts',
    [
      "document.createElement('select');",
      'document["createElement"](`SELECT`);',
      "document.createElementNS('http://www.w3.org/1999/xhtml', 'select');",
      "el('select'); dom.el('textarea');",
      "document.querySelector('input')?.setAttribute('type', 'time');",
      "const field = document.createElement('input');",
      "field.type = 'number'; field.setAttribute('type', 'time');",
      'root.innerHTML = `<select>${options}</select>`;'
    ].join('\n'),
    ['select', 'select', 'select', 'select', 'textarea', 'time', 'number', 'time', 'select']
  );
  await check(
    'src/webview/kit.ts',
    [
      "const box = el('input', 'fsearch');",
      "document.querySelector('select'); // <select>",
      "const tag = 'select'; const data = { type: 'text' }; data.type = 'time';",
      "const html = '<select-menu><input data-type=number><input type=checkbox><button>Go</button>';"
    ].join('\n'),
    []
  );
  await check(
    'src/webview/num_input.ts',
    "const input = document.createElement('input'); input.type = 'text'; input.inputMode = 'numeric';",
    []
  );
  await check('src/test/helpers.ts', "const fixture = '<select>';", []);
});
