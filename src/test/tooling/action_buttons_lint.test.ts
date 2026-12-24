import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { repoRoot } from '../helpers';
import { describe, it } from 'node:test';
import { ESLint, RuleTester } from 'eslint';
import * as actionButtons from '../../../scripts/eslint-action-buttons.cjs';
import * as directives from '../../../scripts/eslint-directives.cjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

new RuleTester().run('action-buttons', actionButtons, {
  valid: [
    "el('span', 'go');",
    "el('span', 'b');",
    "root.querySelector('.cta');",
    "el('button', 'my-action-fill');",
    "el('button', 'data-action-' + kind);",
    'el(`button`, `my-action-${kind}`);',
    "el('span', 'fbtn-danger');",
    "el('button', kind + 'action-');"
  ],
  invalid: [
    ...[
      "el('button', 'action-fill');",
      "node.classList.add('action-fill');",
      'node.innerHTML = `<button class="action-line ${hook}">Go</button>`;',
      "root.querySelector('.action-line');",
      "el('button', 'action-' + kind);",
      "el('button', 'cta ' + 'action-' + kind);",
      "root.querySelector('.action-' + kind);",
      'el(`button`, `action-${kind}`);',
      'el(`button`, `cta action-${kind} ${hook}`);'
    ].map((code) => ({ code, errors: [{ messageId: 'rank' as const }] })),
    ...[
      "el('button', 'b sec');",
      "el('button', 'sact go');",
      "el('button', 'fbtn faction');",
      "el('button', 'fbtn danger');",
      "root.querySelector('.fbtn.danger');"
    ].map((code) => ({ code, errors: [{ messageId: 'retired' as const }] }))
  ]
});

new RuleTester({ plugins: { squadron: { rules: { 'action-buttons': actionButtons } } } }).run(
  'exception-reason',
  directives.rules['exception-reason'],
  {
    valid: [
      '// eslint-disable-next-line squadron/action-buttons -- reads a rank on purpose\nvoid 0;'
    ],
    invalid: [
      '// eslint-disable-next-line squadron/action-buttons\nvoid 0;',
      '// eslint-disable squadron/action-buttons -- too broad\nvoid 0;',
      '// eslint-disable-next-line\nvoid 0;'
    ].map((code) => ({ code, errors: [{ messageId: 'reason' }] }))
  }
);

it('enforces action-button ranks and named exceptions through the real ESLint config', async () => {
  const root = repoRoot();
  const lint = new ESLint({ cwd: root });
  const run = async (code: string, file = 'src/webview/board.ts'): Promise<(string | null)[]> => {
    const [result] = await lint.lintText(code, { filePath: path.join(root, file) });
    assert.ok(result);
    return result.messages.map((message) => message.ruleId);
  };
  for (const code of [
    "document.body.className = 'b sec';",
    "document.body.className = 'action-fill';",
    "void document.querySelector('.action-line');"
  ]) {
    assert.deepEqual(await run(code), ['squadron/action-buttons'], code);
    assert.deepEqual(await run(code, 'src/ui/document.ts'), ['squadron/action-buttons'], code);
  }
  const source = "document.body.className = 'action-fill';";
  assert.deepEqual(await run(source, 'src/ui/css/action_buttons.ts'), []);
  assert.deepEqual(await run(source, 'src/ui/action_class.ts'), []);
  assert.deepEqual(
    await run('// eslint-disable-next-line squadron/action-buttons -- reviewed fixture\n' + source),
    []
  );
  for (const file of ['src/webview/board.ts', 'src/ui/document.ts'])
    for (const code of [
      '// eslint-disable-next-line squadron/action-buttons\n' + source,
      '/* eslint-disable */\n' + source,
      source + ' // eslint-disable-line'
    ])
      assert.deepEqual(await run(code, file), ['squadron/exception-reason'], `${file}: ${code}`);
});
