import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import { ReplySuggestions } from '../../core/reply_suggestions';
import { DEFAULT_WORKER } from '../../core/claude/reply_suggestions';
import type { ReplySourceTurn, SessionHandle } from '../../core/adapter';
import type { Worker } from '../../core/claude/reply_suggestions';

function stubWorker(behavior: Pick<Worker, 'predict' | 'stop'>): Worker {
  return { retirement: undefined, onRetire: () => undefined, ...behavior };
}

const enabled = { enabled: true, workerTtlMs: 60_000 };

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function subject(controller: ReplySuggestions, id: string) {
  const admission = controller.admit('Plan the change.');
  assert.ok(admission);
  const source: ReplySourceTurn = {
    id,
    generation: 0,
    admission,
    reply: 'The plan is ready.',
    truncated: false
  };
  let current: ReplySourceTurn | undefined = source;
  return {
    chatLabel: id,
    handle: {
      get replySource() {
        return current;
      }
    } as SessionHandle,
    invalidate: () => {
      current = undefined;
    }
  };
}

it('keeps a single native reservation across disable and re-enable', async () => {
  let opens = 0;
  let gone = (): void => undefined;
  const firstExit = new Promise<void>((resolve) => {
    gone = resolve;
  });
  const controller = new ReplySuggestions(
    () => {
      const count = ++opens;
      return Promise.resolve(
        stubWorker({
          predict: () => Promise.resolve(['Proceed.']),
          stop: () => (count === 1 ? firstExit : Promise.resolve())
        })
      );
    },
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure(enabled);
  const first = subject(controller, 'first');
  controller.observe(first);
  await tick();
  assert.deepEqual(controller.options(first.handle)?.options, ['Proceed.']);
  controller.configure({ ...enabled, enabled: false });
  assert.equal(controller.lastPrediction(), null);
  controller.configure(enabled);
  const second = subject(controller, 'second');
  controller.observe(second);
  await tick();
  assert.equal(opens, 1);
  assert.deepEqual(controller.options(second.handle)?.options, []);
  gone();
  await tick();
  assert.equal(opens, 2);
  assert.deepEqual(controller.options(second.handle)?.options, ['Proceed.']);
  await controller.shutdown();
});

it('replaces the configured worker only after the old job and native child retire', async () => {
  const opened: string[] = [];
  let finishOld: (options: string[]) => void = () => assert.fail('old job did not start');
  let oldSignal: AbortSignal | undefined;
  let oldGone = (): void => assert.fail('cleanup was not reserved');
  const controller = new ReplySuggestions(
    (_executable, _signal, { model, effort }) => {
      opened.push(`${model}/${effort}`);
      return Promise.resolve(
        opened.length === 1
          ? stubWorker({
              predict: (_source, request) => {
                oldSignal = request.signal;
                return new Promise<string[]>((resolve) => {
                  finishOld = resolve;
                });
              },
              stop: () =>
                new Promise<void>((resolve) => {
                  oldGone = resolve;
                })
            })
          : stubWorker({
              predict: () => Promise.resolve(['From the new worker.']),
              stop: () => Promise.resolve()
            })
      );
    },
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure(enabled);
  const old = subject(controller, 'old');
  controller.observe(old);
  await tick();
  const choice = { ...DEFAULT_WORKER, effort: 'medium' };
  controller.configure({ ...enabled, choice });
  assert.equal(oldSignal?.aborted, true);
  assert.equal(controller.options(old.handle), undefined);
  const next = subject(controller, 'next');
  controller.observe(next);
  finishOld(['Stale.']);
  await tick();
  assert.deepEqual(opened, ['claude-sonnet-5-5/low']);
  oldGone();
  await tick();
  assert.deepEqual(opened, ['claude-sonnet-5-5/low', 'claude-sonnet-5-5/medium']);
  controller.configure({ ...enabled, choice: { ...choice } });
  assert.deepEqual(controller.options(next.handle)?.options, ['From the new worker.']);
  await controller.shutdown();
});

it('discards a late invalidated result and dedupes an empty result', async () => {
  let replies = 0;
  let finish: (value: string[]) => void = () => {
    assert.fail('prediction did not start');
  };
  const controller = new ReplySuggestions(
    () =>
      Promise.resolve(
        stubWorker({
          predict: () => {
            replies++;
            return new Promise<string[]>((resolve) => {
              finish = resolve;
            });
          },
          stop: () => Promise.resolve()
        })
      ),
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure(enabled);
  const old = subject(controller, 'old');
  const current = subject(controller, 'current');
  controller.observe(old);
  await tick();
  old.invalidate();
  controller.observe(current);
  finish(['Old reply.']);
  await tick();
  assert.equal(controller.options(old.handle), undefined);
  finish([]);
  await tick();
  controller.observe(current);
  await tick();
  assert.equal(replies, 2);
  await controller.shutdown();
});

it('holds the worker slot after a timed-out job until native exit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let opens = 0;
  let retires = 0;
  let release = (): void => undefined;
  const gone = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new ReplySuggestions(
    () => {
      opens++;
      return Promise.resolve(
        stubWorker({
          predict: (_source, { signal }) =>
            new Promise<string[]>((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('cancelled')), {
                once: true
              });
            }),
          stop: () => {
            retires++;
            return gone;
          }
        })
      );
    },
    () => undefined,
    () => undefined
  );
  assert.equal(controller.admit('Draft a plan.'), undefined);
  controller.configure(enabled);
  const first = subject(controller, 'first');
  controller.observe(first);
  await tick();
  assert.equal(opens, 1);
  t.mock.timers.tick(14_999);
  controller.configure({ ...enabled, idleSeconds: 2 });
  await tick();
  assert.equal(retires, 0);
  t.mock.timers.tick(1);
  await tick();
  const second = subject(controller, 'second');
  controller.observe(second);
  await tick();
  assert.equal(retires, 1);
  assert.equal(opens, 1);
  release();
  await tick();
  assert.equal(opens, 2);
  await controller.shutdown();
});

it('closes the worker at the default idle deadline and waits for native cleanup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  let opens = 0;
  let closes = 0;
  let release = (): void => assert.fail('cleanup did not start');
  const firstExit = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new ReplySuggestions(
    () => {
      const count = ++opens;
      return Promise.resolve(
        stubWorker({
          predict: () => Promise.resolve(['Proceed.']),
          stop: () => {
            closes++;
            return count === 1 ? firstExit : Promise.resolve();
          }
        })
      );
    },
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure(enabled);
  const first = subject(controller, 'first');
  controller.observe(first);
  await tick();
  t.mock.timers.tick(29_999);
  controller.observe(first);
  assert.equal(closes, 0);
  t.mock.timers.tick(1);
  await tick();
  assert.equal(closes, 1);
  assert.deepEqual(controller.options(first.handle)?.options, ['Proceed.']);
  assert.deepEqual(controller.lastPrediction(), {
    chatLabel: 'first',
    request: 'Plan the change.',
    requestTruncated: false,
    reply: 'The plan is ready.',
    replyTruncated: false,
    options: ['Proceed.']
  });
  const next = subject(controller, 'next');
  controller.observe(next);
  await tick();
  assert.equal(opens, 1);
  release();
  await tick();
  assert.equal(opens, 2);
  assert.equal(controller.lastPrediction()?.chatLabel, 'next');
  await controller.shutdown();
  assert.equal(controller.lastPrediction(), null);
});

it('replaces an inspection record only with a successful prediction, including an empty result', async () => {
  let failures = 0;
  const controller = new ReplySuggestions(
    () =>
      Promise.resolve(
        stubWorker({
          predict: ({ id }) => {
            if (id === 'failed') return Promise.reject(new Error('worker exited'));
            return Promise.resolve(id === 'empty' ? [] : ['Proceed.']);
          },
          stop: () => Promise.resolve()
        })
      ),
    () => undefined,
    () => failures++
  );
  controller.configure(enabled);
  controller.observe(subject(controller, 'first'));
  await tick();
  assert.deepEqual(controller.lastPrediction()?.options, ['Proceed.']);
  controller.observe(subject(controller, 'failed'));
  await tick();
  assert.equal(failures, 1);
  assert.equal(controller.lastPrediction()?.chatLabel, 'first');
  controller.observe(subject(controller, 'empty'));
  await tick();
  assert.equal(controller.lastPrediction()?.chatLabel, 'empty');
  assert.deepEqual(controller.lastPrediction()?.options, []);
  await controller.shutdown();
});

it('caps the live idle timeout at the worker provider TTL from the original idle start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  let closes = 0;
  const controller = new ReplySuggestions(
    () =>
      Promise.resolve(
        stubWorker({
          predict: () => Promise.resolve(['Proceed.']),
          stop: () => {
            closes++;
            return Promise.resolve();
          }
        })
      ),
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure({ ...enabled, idleSeconds: 5 });
  const first = subject(controller, 'first');
  controller.observe(first);
  await tick();
  t.mock.timers.tick(4_000);
  controller.configure({ ...enabled, idleSeconds: 90 });
  t.mock.timers.tick(2_000);
  controller.configure({ ...enabled, idleSeconds: 90, workerTtlMs: 20_000 });
  t.mock.timers.tick(13_999);
  await tick();
  assert.equal(closes, 0);
  assert.deepEqual(controller.options(first.handle)?.options, ['Proceed.']);
  t.mock.timers.tick(1);
  await tick();
  assert.equal(closes, 1);
  await controller.shutdown();
});

it('closes an idle worker immediately if a shorter timeout has already elapsed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  let closes = 0;
  const controller = new ReplySuggestions(
    () =>
      Promise.resolve(
        stubWorker({
          predict: () => Promise.resolve([]),
          stop: () => {
            closes++;
            return Promise.resolve();
          }
        })
      ),
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure({ ...enabled, idleSeconds: 10 });
  controller.observe(subject(controller, 'first'));
  await tick();
  t.mock.timers.tick(5_000);
  controller.configure({ ...enabled, idleSeconds: 4 });
  await tick();
  assert.equal(closes, 1);
  assert.equal(controller.lastPrediction()?.chatLabel, 'first');
  assert.deepEqual(controller.lastPrediction()?.options, []);
  await controller.shutdown();
});

it('withdraws pre-write permission on selection and source changes', async () => {
  let authorize: () => boolean = () => assert.fail('prediction did not reach reset');
  let resetReady = (): void => undefined;
  let payloads = 0;
  const controller = new ReplySuggestions(
    () =>
      Promise.resolve(
        stubWorker({
          predict: (_source, request) => {
            authorize = request.authorize;
            return new Promise<string[] | undefined>((resolve) => {
              resetReady = () => {
                if (!authorize()) resolve(undefined);
                else {
                  payloads++;
                  resolve(['Proceed.']);
                }
              };
            });
          },
          stop: () => Promise.resolve()
        })
      ),
    () => undefined,
    () => assert.fail('unexpected worker failure')
  );
  controller.configure(enabled);
  const origin = subject(controller, 'origin');
  controller.observe(origin);
  await tick();
  assert.equal(authorize(), true);
  controller.observe();
  assert.equal(authorize(), false);
  resetReady();
  await tick();
  controller.observe(origin);
  await tick();
  assert.equal(authorize(), true, 'reselection can retry a skipped exchange');
  origin.invalidate();
  assert.equal(authorize(), false);
  resetReady();
  await tick();
  assert.equal(payloads, 0);
  await controller.shutdown();
});

it('retires an idle worker without consuming the next source and hides all its protocol-invalid results', async () => {
  let opens = 0;
  let notify: Parameters<Worker['onRetire']>[0] = () => assert.fail('retirement was not observed');
  let retirement: Worker['retirement'] = undefined;
  let release = (): void => undefined;
  const gone = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new ReplySuggestions(
    () => {
      if (++opens !== 1)
        return Promise.resolve(
          stubWorker({
            predict: () => Promise.resolve(['Fresh option.']),
            stop: () => Promise.resolve()
          })
        );
      return Promise.resolve({
        get retirement() {
          return retirement;
        },
        onRetire: (listener) => {
          notify = listener;
        },
        predict: () => Promise.resolve(['Original option.']),
        stop: () => gone
      });
    },
    () => undefined,
    () => assert.fail('next source was dispatched to a retired worker')
  );
  controller.configure(enabled);
  const first = subject(controller, 'first');
  const second = subject(controller, 'second');
  const third = subject(controller, 'third');
  controller.observe(first);
  await tick();
  controller.observe(second);
  await tick();
  assert.deepEqual(controller.options(first.handle)?.options, ['Original option.']);
  assert.deepEqual(controller.options(second.handle)?.options, ['Original option.']);
  retirement = 'protocol';
  notify(retirement);
  assert.equal(controller.lastPrediction(), null);
  controller.observe(third);
  await tick();
  assert.deepEqual(controller.options(first.handle)?.options, []);
  assert.deepEqual(controller.options(second.handle)?.options, []);
  assert.equal(opens, 1);
  release();
  await tick();
  assert.deepEqual(controller.options(third.handle)?.options, ['Fresh option.']);
  await controller.shutdown();
});
