import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as threadSync from '../../ui/thread_sync';

const turn = (text: string): ExchangeView => ({
  role: 'assistant',
  text,
  blocks: [{ prose: text }]
});

const ask: PendingRequestView = {
  requestId: 'req-1',
  kind: 'ask',
  questions: [{ question: 'Which way?', multiSelect: false, options: [{ label: 'Left' }] }]
};

/** No key is set to `undefined`: apply deletes an unset key, and strict
 * deepEqual tells a missing key from an undefined one. */
const thread = (exchanges: ExchangeView[], over: Partial<ThreadView> = {}): ThreadView => ({
  pid: 7,
  name: 'session 7',
  fullCwd: '/proj',
  status: 'busy',
  reading: { word: 'busy', tally: 'busy' },
  canControl: true,
  canInterrupt: true,
  startedAt: 1000,
  updatedAt: 1000,
  cacheTtlMs: 60 * 60_000,
  owned: true,
  canSend: true,
  canAttach: true,
  canModel: true,
  who: 'claude',
  exchanges,
  ...over
});

const publication: ThreadPublication = { selection: 'select-1', generation: 0, sequence: 2 };

const [x, y, z, a] = [turn('x'), turn('y'), turn('z'), turn('a')];

describe('thread_sync', () => {
  const rows: {
    name: string;
    before: ThreadView;
    after: ThreadView;
    changes?: ThreadPatchMessage['changes'];
    unset?: ThreadPatchMessage['unset'];
    splice: ThreadPatchMessage['splice'];
  }[] = [
    {
      name: 'carries a metadata change alone when no turn moved',
      before: thread([x, y]),
      after: thread([x, y], { status: 'idle' }),
      changes: { status: 'idle' },
      splice: { at: 2, remove: 0, exchanges: [] }
    },
    {
      name: 'evicts options when the completed turn is superseded',
      before: thread([x, y], { replySuggestions: { completion: 'old', options: ['Proceed.'] } }),
      after: thread([x, y]),
      unset: ['replySuggestions'],
      splice: { at: 2, remove: 0, exchanges: [] }
    },
    {
      name: 'sends only the appended turn of a growing stream',
      before: thread([x, y]),
      after: thread([x, y, z]),
      splice: { at: 2, remove: 0, exchanges: [z] }
    },
    {
      name: 'replaces only the last turn as it grows',
      before: thread([x, y]),
      after: thread([x, turn('y and more')]),
      splice: { at: 1, remove: 1, exchanges: [turn('y and more')] }
    },
    {
      name: 'replaces only an edited middle turn',
      before: thread([x, y, z]),
      after: thread([x, turn('y edited'), z]),
      splice: { at: 1, remove: 1, exchanges: [turn('y edited')] }
    },
    {
      name: 'appends once to a run of identical turns',
      before: thread([a, a]),
      after: thread([a, a, a]),
      splice: { at: 2, remove: 0, exchanges: [a] }
    },
    {
      name: 'drops the tail of a run of identical turns',
      before: thread([a, a, a]),
      after: thread([a]),
      splice: { at: 1, remove: 2, exchanges: [] }
    },
    {
      name: 'raises a question and clears hidden history',
      before: thread([x], { historyAvailable: true }),
      after: thread([x], { pending: [ask] }),
      changes: { pending: [ask] },
      unset: ['historyAvailable'],
      splice: { at: 1, remove: 0, exchanges: [] }
    },
    {
      name: 'removes an answered question',
      before: thread([x], { pending: [ask] }),
      after: thread([x]),
      unset: ['pending'],
      splice: { at: 1, remove: 0, exchanges: [] }
    }
  ];

  for (const row of rows)
    it(row.name, () => {
      const message = threadSync.patch(row.before, row.after, publication, 10, 11);
      assert.deepEqual(message, {
        type: 'threadPatch',
        ...publication,
        pid: 7,
        startedAt: 1000,
        base: 10,
        revision: 11,
        changes: row.changes ?? {},
        unset: row.unset ?? [],
        splice: row.splice
      });
      assert.deepEqual(threadSync.apply(row.before, message), row.after);
    });

  it('refuses a splice past the end of the thread it is applied to', () => {
    const message = threadSync.patch(thread([x, y]), thread([x, z]), publication, 10, 11);
    assert.equal(threadSync.apply(thread([x]), message), undefined);
  });
});

describe('thread publication', () => {
  it('keeps the snapshot on a character-length tie even when its Unicode bytes weigh more', () => {
    const before = thread([], { name: '' });
    const after = thread([], {
      name: '',
      fullCwd: '/new',
      status: 'idle',
      reading: { word: 'done', tally: 'done' },
      canControl: false,
      canInterrupt: false,
      updatedAt: 1001,
      cacheTtlMs: 1,
      owned: false,
      canSend: false,
      canAttach: false,
      canModel: false
    });
    const publication = { selection: 'a', generation: 0, sequence: 2, revision: 2 };
    const delta = threadSync.patch(before, after, publication, 1, 2);
    const snapshot: ThreadMessage = { type: 'thread', ...publication, thread: after };
    const padding = JSON.stringify(delta).length - JSON.stringify(snapshot).length;
    assert.ok(padding > 0);
    before.name = after.name = '繁'.repeat(padding);
    assert.equal(JSON.stringify(delta).length, JSON.stringify(snapshot).length);
    assert.ok(
      Buffer.byteLength(JSON.stringify(delta)) < Buffer.byteLength(JSON.stringify(snapshot))
    );
    const publisher = new threadSync.Publisher();
    publisher.publish(before, 'a', 0, 0);
    assert.equal(publisher.publish(after, 'a', 0, 1)?.type, 'thread');
  });

  it('suppresses unchanged content until exactly 15 seconds after the last emission', () => {
    const publisher = new threadSync.Publisher();
    const view = thread([x]);
    assert.equal(publisher.publish(view, 'a', 0, 0)?.type, 'thread');
    assert.equal(publisher.publish(view, 'a', 0, 14_999), undefined);
    assert.equal(publisher.publish(view, 'a', 0, 15_000)?.type, 'thread');
  });

  it('slides recovery with changed publications and reconstructs each update', () => {
    const publisher = new threadSync.Publisher();
    const history = turn('History. '.repeat(100));
    let received = thread([history]);
    publisher.publish(received, 'a', 0, 0);
    for (const now of [10_000, 20_000]) {
      const expected = thread([history, turn(`繁體中文🙂 ${now}`)]);
      const message = publisher.publish(expected, 'a', 0, now);
      assert.equal(message?.type, 'threadPatch');
      assert.ok(message?.type === 'threadPatch');
      received = threadSync.apply(received, message)!;
      assert.deepEqual(received, expected);
    }
    assert.equal(publisher.publish(received, 'a', 0, 34_999), undefined);
    assert.equal(publisher.publish(received, 'a', 0, 35_000)?.type, 'thread');
  });

  it('recovers on reset, selection and generation changes without reusing counters', () => {
    const publisher = new threadSync.Publisher();
    const view = thread([x]);
    const first = publisher.publish(view, 'a', 0, 0);
    publisher.reset();
    const reset = publisher.publish(view, 'a', 0, 1);
    const selected = publisher.publish(view, 'b', 0, 2);
    const cleared = publisher.publish(view, 'b', 1, 3);
    for (const [index, message] of [first, reset, selected, cleared].entries()) {
      assert.equal(message?.type, 'thread');
      assert.equal(message?.sequence, index + 1);
      assert.equal(message?.revision, index + 1);
    }
    assert.equal(publisher.publish(view, 'b', 1, 4), undefined);
  });
});
