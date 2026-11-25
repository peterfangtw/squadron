import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import * as transfer from './thread_transfer_helpers';

it('preserves fold positions while normalizing authored timestamps', () => {
  const view = transfer.workloads()['stream']![0]!.view;
  const first = view.exchanges[0] as AuthoredView;
  const normalized = transfer.normalize(
    {
      ...view,
      exchanges: [{ ...first, at: 1234 }, ...view.exchanges.slice(1)],
      folds: [{ at: 2, hides: [2], key: 'f|1234', ms: 500 }]
    },
    '/work',
    new Map()
  );
  assert.equal(normalized.folds?.[0]?.at, 2);
  assert.deepEqual(normalized.folds?.[0]?.hides, [2]);
  assert.equal((normalized.exchanges[0] as AuthoredView).at, 1_700_000_000_000);
});

for (const [name, steps] of Object.entries(transfer.workloads()))
  it(`bounds ${name} transfer while preserving the complete thread`, () => {
    const started = performance.now();
    const result = transfer.measure(steps);
    assert.deepEqual(transfer.measure(steps), result, 'fixed workload is repeatable');
    console.log(
      `Thread transfer ${name}: ${(performance.now() - started).toFixed(1)}ms (two replays)`
    );
    transfer.verify(name, result);
  });
