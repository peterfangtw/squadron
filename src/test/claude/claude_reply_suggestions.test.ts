import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import { DEFAULT_WORKER, PredictionPipe, workerChoice } from '../../core/claude/reply_suggestions';
import { childTransport } from '../../core/session';
import * as executables from '../../core/platform/executables';
import type { ReplySourceTurn } from '../../core/adapter';
import { testPlatform } from '../home';

const source: ReplySourceTurn = {
  id: 'turn',
  generation: 0,
  admission: { text: 'Plan the change.', generation: 1, truncated: false },
  reply: 'The plan is ready.',
  truncated: false
};

const prediction = (authorize = () => true) => ({
  signal: new AbortController().signal,
  authorize
});

function wire(model = DEFAULT_WORKER.model) {
  let receive: (value: unknown) => void = () => undefined;
  let endOutput: () => void = () => undefined;
  const writes: unknown[] = [];
  let stops = 0;
  const pipe = new PredictionPipe(
    {
      write: (value) => {
        writes.push(value);
      },
      onLine: (callback) => {
        receive = callback;
      },
      onExit: () => undefined,
      onEnd: (callback) => {
        endOutput = callback;
      },
      close: () => undefined
    },
    model,
    () => {
      stops++;
      return Promise.resolve();
    }
  );
  const init = (sessionId: string, tools = ['StructuredOutput'], reading = model) =>
    receive({
      type: 'system',
      subtype: 'init',
      model: reading,
      session_id: sessionId,
      tools,
      mcp_servers: []
    });
  const result = (sessionId: string, numTurns: number, options?: string[]) =>
    receive({
      type: 'result',
      subtype: 'success',
      is_error: false,
      session_id: sessionId,
      num_turns: numTurns,
      terminal_reason: 'completed',
      ...(options ? { structured_output: { suggestions: options } } : {})
    });
  return {
    pipe,
    writes,
    init,
    result,
    stops: () => stops,
    endOutput: () => endOutput(),
    receive: (value: unknown) => receive(value)
  };
}

it('validates the model and effort together for worker launches', () => {
  const model = 'claude-haiku-5-5';
  assert.deepEqual(workerChoice({ model, effort: 'low' }), { model, effort: 'low' });
  assert.equal(workerChoice({ model, effort: 'medium' }), undefined);
  assert.equal(workerChoice({ model: 'claude-opus-5-5', effort: 'low' }), undefined);
  assert.equal(workerChoice({ model, effort: ['low'] }), undefined);
});

it('rejects a different init model before sending the exchange', async () => {
  const { pipe, writes, init } = wire('claude-haiku-5-5');
  const reply = pipe.predict(source, prediction());
  init('wrong-model', ['StructuredOutput'], DEFAULT_WORKER.model);
  await assert.rejects(reply, /stopped/);
  assert.equal(writes.length, 1);
  await pipe.stop();
});

it('accepts Haiku thinking counters only for the active prediction session', async () => {
  const { pipe, init, result, receive } = wire('claude-haiku-5-5');
  const thinking = { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 50 };
  const reply = pipe.predict(source, prediction());
  init('first');
  result('first', 0);
  await Promise.resolve();
  receive({ ...thinking, session_id: 'first' });
  result('first', 2, ['Proceed.']);
  assert.deepEqual(await reply, ['Proceed.']);
  const next = pipe.predict(source, prediction());
  init('second');
  result('second', 0);
  await Promise.resolve();
  receive({ ...thinking, session_id: 'first' });
  await assert.rejects(next, /stopped/);
  await pipe.stop();
});

it('waits for both reset frames and accepts the measured same-session init', async () => {
  const { pipe, writes, init, result, receive } = wire();
  const reply = pipe.predict(source, prediction());
  receive({ type: 'conversation_reset' });
  result('new-session', 0);
  await Promise.resolve();
  assert.equal(writes.length, 1, 'source must wait for capability evidence');
  init('new-session');
  await Promise.resolve();
  assert.equal(writes.length, 2);
  init('new-session');
  result('new-session', 2, [' Continue. ', 'continue.']);
  assert.deepEqual(await reply, ['Continue.']);
  await pipe.stop();
});

it('retires a launch with another tool before writing source text', async () => {
  const { pipe, writes, init, stops } = wire();
  const reply = pipe.predict(source, prediction());
  init('new-session', ['StructuredOutput', 'Bash']);
  await assert.rejects(reply, /stopped/);
  assert.equal(writes.length, 1);
  await pipe.stop();
  assert.equal(stops(), 1);
});

it('never accepts a structured result from the previous reset session', async () => {
  const { pipe, init, result } = wire();
  const request = prediction();
  const first = pipe.predict(source, request);
  init('first');
  result('first', 0);
  await Promise.resolve();
  result('first', 2, []);
  assert.deepEqual(await first, []);
  const second = pipe.predict(source, request);
  init('second');
  result('second', 0);
  await Promise.resolve();
  result('first', 2, ['Old job.']);
  await assert.rejects(second, /stopped/);
  await pipe.stop();
});

it('checks authorization again after waiting for reset before writing chat text', async () => {
  const { pipe, writes, init, result } = wire();
  let eligible = true;
  const pending = pipe.predict(
    source,
    prediction(() => eligible)
  );
  init('new-session');
  eligible = false;
  result('new-session', 0);
  assert.equal(await pending, undefined);
  assert.equal(writes.length, 1);
  eligible = true;
  const reselected = pipe.predict(
    source,
    prediction(() => eligible)
  );
  init('another-session');
  result('another-session', 0);
  await Promise.resolve();
  assert.equal(writes.length, 3);
  result('another-session', 2, ['Proceed.']);
  assert.deepEqual(await reselected, ['Proceed.']);
  await pipe.stop();
});

it('rejects duplicate terminals arriving in one batch', async () => {
  const { pipe, init, result } = wire();
  const pending = pipe.predict(source, prediction());
  init('new-session');
  result('new-session', 0);
  await Promise.resolve();
  result('new-session', 2, ['First result.']);
  result('new-session', 2, ['Duplicate result.']);
  await assert.rejects(pending, /stopped/);
  await pipe.stop();
});

it('announces a protocol retirement when a later duplicate arrives', async () => {
  const { pipe, init, result } = wire();
  const retired: string[] = [];
  pipe.onRetire((reason) => {
    retired.push(reason);
  });
  const pending = pipe.predict(source, prediction());
  init('new-session');
  result('new-session', 0);
  await Promise.resolve();
  result('new-session', 2, ['First result.']);
  assert.deepEqual(await pending, ['First result.']);
  result('new-session', 2, ['Duplicate result.']);
  assert.deepEqual(retired, ['protocol']);
  await pipe.stop();
});

it('rejects fractional and overflow terminal turn counts', async () => {
  for (const count of [1.5, Infinity]) {
    const { pipe, init, result } = wire();
    const pending = pipe.predict(source, prediction());
    init('new-session');
    result('new-session', 0);
    await Promise.resolve();
    result('new-session', count, ['Valid option text.']);
    await assert.rejects(pending, /stopped/);
    await pipe.stop();
  }
});

for (const invalid of [
  { session_id: false },
  { usage: { input_tokens: '0' } },
  { structured_output: { suggestions: [] } }
]) {
  it(`rejects reset with an invalid ${Object.keys(invalid)[0]}`, async () => {
    const { pipe, writes, init, receive } = wire();
    const pending = pipe.predict(source, prediction());
    init('new-session');
    receive({ type: 'result', subtype: 'success', is_error: false, num_turns: 0, ...invalid });
    await assert.rejects(pending, /stopped/);
    assert.equal(writes.length, 1);
    await pipe.stop();
  });
}

it('retires on malformed JSON before otherwise valid reset proof', { timeout: 3000 }, async (t) => {
  const transport = childTransport({
    bin: executables.named(process.execPath),
    cwd: process.cwd(),
    args: [
      '-e',
      `
      let turn = 0;
      require('node:readline').createInterface({input:process.stdin}).on('line', () => {
        const send = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n');
        const result = {type:'result', subtype:'success', is_error:false, session_id:'fresh'};
        if (++turn === 1) {
          process.stdout.write('not-json\\n');
          send({type:'system', subtype:'init', session_id:'fresh', model:'claude-sonnet-5-5',
            tools:['StructuredOutput'], mcp_servers:[]});
          send({...result, num_turns:0});
        } else {
          send({...result, num_turns:2, terminal_reason:'completed',
            structured_output:{suggestions:['Unexpected prediction.']}});
        }
      });
    `
    ]
  });
  const pipe = new PredictionPipe(transport, DEFAULT_WORKER.model, async () => {
    transport.close();
    await transport.exited;
  });
  t.after(() => pipe.stop());
  await assert.rejects(pipe.predict(source, prediction()), /stopped/);
});

it('retires on output EOF without a process exit', async () => {
  const { endOutput, pipe, stops } = wire();
  const pending = pipe.predict(source, prediction());
  endOutput();
  await assert.rejects(pending, /stopped/);
  await pipe.stop();
  assert.equal(stops(), 1);
});

it(
  'retires on stdout EOF even when the child is still reading stdin',
  {
    timeout: 3000,
    skip: testPlatform() === 'win32' && 'win32: closing Node?s fd 1 leaves the inherited pipe open'
  },
  async (t) => {
    const transport = childTransport({
      bin: executables.named(process.execPath),
      cwd: process.cwd(),
      args: ['-e', 'process.stdin.resume(); require("node:fs").closeSync(1);']
    });
    const pipe = new PredictionPipe(transport, DEFAULT_WORKER.model, async () => {
      transport.close();
      await transport.exited;
    });
    t.after(() => pipe.stop());
    await assert.rejects(pipe.predict(source, prediction()), /stopped/);
  }
);
