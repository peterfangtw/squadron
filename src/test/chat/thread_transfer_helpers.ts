import * as assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as threadSync from '../../ui/thread_sync';
import { repoRoot } from '../helpers';

export type Step = { at: number; view: ThreadView; recovery?: true; reset?: true };
const metrics = [
  'initialBytes',
  'updateBytes',
  'largestBytes',
  'messages',
  'recoveryBytes'
] as const;
type Metrics = Record<(typeof metrics)[number], number>;
export type Measurement = { inputSha256: string; observed: Metrics };
const scenarios = ['stream', 'tool', 'recovery', 'adapter-claude', 'adapter-codex', 'adapter-grok'];
const epoch = 1_700_000_000_000;

export function normalize(view: ThreadView, cwd: string, ids: Map<string, string>): ThreadView {
  return JSON.parse(
    JSON.stringify(
      view,
      function (this: Record<string, unknown> | ThreadView, key, value: unknown) {
        if (
          typeof value === 'number' &&
          ((this === view && ['startedAt', 'updatedAt', 'cacheFrom', 'cacheUntil'].includes(key)) ||
            (key === 'at' && 'role' in this && typeof this.role === 'string'))
        )
          return epoch;
        if (
          key === 'ms' &&
          typeof value === 'number' &&
          'hides' in this &&
          Array.isArray(this.hides)
        )
          return 1000;
        if (typeof value !== 'string') return value;
        if (key === 'key' && /^f\|\d+$/.test(value)) return `f|${epoch}`;
        if (key === 'id') {
          if (!ids.has(value))
            ids.set(value, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
          return ids.get(value);
        }
        if (key === 'fullCwd' || key === 'liveCwd') return '/work';
        if (key === 'ref') return '@squadron[4242][/work/trace.jsonl]';
        return value.replaceAll(cwd, '/work');
      }
    )
  ) as ThreadView;
}

export function measure(steps: readonly Step[], fixture: unknown = steps): Measurement {
  const publisher = new threadSync.Publisher();
  const observed: Metrics = {
    initialBytes: 0,
    updateBytes: 0,
    largestBytes: 0,
    messages: 0,
    recoveryBytes: 0
  };
  let received: ThreadView | undefined;
  let revision = 0;
  for (const step of steps) {
    if (step.reset) publisher.reset();
    const expected = JSON.parse(JSON.stringify(step.view)) as ThreadView;
    const message = publisher.publish(expected, 'budget', 0, step.at);
    if (message) {
      assert.ok(message.revision !== undefined && message.revision > revision);
      if (message.type === 'threadPatch') {
        assert.equal(message.base, revision);
        assert.ok(received);
        received = threadSync.apply(received, message);
      } else received = message.thread;
      revision = message.revision;
      const bytes = Buffer.byteLength(JSON.stringify(message));
      observed.largestBytes = Math.max(observed.largestBytes, bytes);
      if (observed.messages === 0) observed.initialBytes = bytes;
      else if (step.recovery) {
        assert.equal(message.type, 'thread', 'recovery must replace the content base');
        observed.recoveryBytes += bytes;
      } else observed.updateBytes += bytes;
      observed.messages++;
    }
    assert.deepEqual(received, expected, 'publication preserves every input field and exchange');
  }
  assert.ok(observed.messages > 0);
  return {
    inputSha256: crypto.createHash('sha256').update(JSON.stringify(fixture)).digest('hex'),
    observed
  };
}

export function verify(name: string, result: Measurement): void {
  assert.ok(scenarios.includes(name));
  console.log(`THREAD_TRANSFER ${JSON.stringify({ name, ...result })}`);
  const run = process.env['SQUADRON_RUN'];
  const artifact = run ? path.join(run, `thread-transfer-${name}.json`) : undefined;
  if (artifact) fs.writeFileSync(artifact, JSON.stringify(result, null, 2) + '\n');
  const data: unknown = JSON.parse(
    fs.readFileSync(path.join(repoRoot(), 'src/test/fixtures/thread-transfer.json'), 'utf8')
  );
  assert.ok(
    record(data) && data.schemaVersion === 1 && record(data.scenarios),
    'invalid transfer baseline schema'
  );
  assert.deepEqual(
    Object.keys(data.scenarios).sort(),
    [...scenarios].sort(),
    'baseline scenario set'
  );
  for (const entry of Object.values(data.scenarios)) {
    assert.ok(
      record(entry) &&
        typeof entry.inputSha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(entry.inputSha256)
    );
    for (const key of ['baseline', 'ceiling']) {
      const values: unknown = entry[key];
      assert.ok(record(values));
      assert.deepEqual(Object.keys(values).sort(), [...metrics].sort());
      for (const value of Object.values(values))
        assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
    }
  }
  const entry = data.scenarios[name] as {
    inputSha256: string;
    baseline: Metrics;
    ceiling: Metrics;
  };
  assert.equal(
    result.inputSha256,
    entry.inputSha256,
    `${name}: workload changed; review the fixture and baseline explicitly`
  );
  const rows = metrics.map((metric) => ({
    metric,
    baseline: entry.baseline[metric],
    candidate: result.observed[metric],
    delta: result.observed[metric] - entry.baseline[metric],
    ceiling: entry.ceiling[metric],
    pass: result.observed[metric] <= entry.ceiling[metric]
  }));
  console.log(
    `Thread transfer: ${name}\nmetric | baseline | candidate | delta | ceiling | result\n` +
      rows
        .map(
          (row) =>
            `${row.metric} | ${row.baseline} | ${row.candidate} | ${row.delta} | ${row.ceiling} | ${row.pass ? 'PASS' : 'FAIL'}`
        )
        .join('\n')
  );
  if (artifact)
    fs.writeFileSync(
      artifact,
      JSON.stringify(
        { ...result, baseline: entry.baseline, ceiling: entry.ceiling, rows },
        null,
        2
      ) + '\n'
    );
  assert.deepEqual(
    rows.filter((row) => !row.pass),
    [],
    `${name}: thread transfer budget exceeded`
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function authored(text: string): AuthoredView {
  return { role: 'assistant', text, blocks: [{ html: `<p>${text}</p>` }] };
}

export function workloads(): Record<string, Step[]> {
  const history = Array.from({ length: 20 }, (_, i) =>
    authored(`${String(i).padStart(2, '0')}:` + 'h'.repeat(2045))
  );
  const view: ThreadView = {
    pid: 7,
    name: 'Transfer budget',
    fullCwd: '/work',
    status: 'busy',
    reading: { word: 'busy', tally: 'busy' },
    canControl: true,
    canInterrupt: true,
    startedAt: epoch,
    updatedAt: epoch,
    cacheTtlMs: 3_600_000,
    owned: true,
    canSend: true,
    canAttach: true,
    canModel: true,
    who: 'claude',
    exchanges: history
  };
  const stream: Step[] = [{ at: 0, view }];
  for (let i = 1; i <= 32; i++)
    stream.push({
      at: i * 1000,
      view: {
        ...view,
        exchanges: [...history, authored(('a'.repeat(512) + '繁體中文🙂').repeat(i))]
      }
    });
  const tool: ThreadView = {
    ...view,
    exchanges: [
      ...history,
      {
        role: 'assistant',
        text: 'Tool complete',
        blocks: [{ summary: 'Ran command', output: 't'.repeat(64 * 1024) }]
      }
    ]
  };
  return {
    stream,
    tool: [
      { at: 0, view },
      { at: 1000, view: tool },
      { at: 2000, view: { ...tool, status: 'idle' } }
    ],
    recovery: [
      { at: 0, view },
      { at: 14_999, view },
      { at: 15_000, view, recovery: true },
      { at: 15_001, view, recovery: true, reset: true }
    ]
  };
}
