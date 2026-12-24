import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  newDraft,
  assertedMessageBody,
  cardView,
  groupView,
  openPanel,
  openThread,
  stateMessage,
  threadView,
  type Panel,
  enter,
  importComposer
} from '../harness';

describe('the outbox', () => {
  it('shows held messages in a pinned queue block with dismiss', (t) => {
    const thr = threadView({ status: 'busy', queued: [{ id: 'q1', text: 'later' }] });
    const p = openThread(t, thr);
    const block = p.window.document.querySelector('#thread .outbox');
    assert.ok(block, 'held outbox is a .outbox');
    // Not .qblock: that name belongs to the ask layer, and sharing it let a
    // later rule take the outbox's flex and margin away.
    assert.equal(p.window.document.querySelector('#thread .qblock'), null);
    const turn = block?.querySelector('.turn.queued');
    assert.ok(turn?.textContent?.includes('queued'));
    assert.equal(turn?.querySelector('.body')?.textContent, 'later');
    assert.ok(block?.querySelector('.qbar'), 'subheader with count / send now');
    const dismiss = [...(block?.querySelectorAll<HTMLButtonElement>('.qact') ?? [])].find(
      (b) => b.textContent === 'Dismiss'
    );
    dismiss?.click();
    assert.deepEqual(assertedMessageBody(p.posted.at(-1)), {
      type: 'dismissQueued',
      pid: thr.pid,
      id: 'q1'
    });
  });

  it('confirms send-now on the queue bar before posting', (t) => {
    const thr = threadView({
      status: 'busy',
      queued: [
        { id: 'a', text: 'one' },
        { id: 'b', text: 'two' }
      ]
    });
    const p = openThread(t, thr);
    const send = [...p.window.document.querySelectorAll<HTMLButtonElement>('.qbar .qact')].find(
      (b) => b.textContent === 'Send now'
    );
    assert.ok(send);
    const before = p.posted.length;
    send?.click();
    assert.equal(p.posted.length, before, 'confirm is local — no post yet');
    const go = [...p.window.document.querySelectorAll<HTMLButtonElement>('.qbar .qact')].find(
      (b) => b.textContent === 'Confirm'
    );
    go?.click();
    assert.deepEqual(assertedMessageBody(p.posted.at(-1)), { type: 'sendNow', pid: thr.pid });
  });

  it('disarms send-now when the reader leaves for New, so returning is not one click from a stop', (t) => {
    // The confirm belonged to a module `let` that only `renderThread` cleared,
    // and opening a draft does not go through it. Re-selecting the session
    // then drew the bar already confirming, with Confirm under the cursor.
    const thr = threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] });
    const p = openThread(t, thr);
    const armed = (): boolean => !!p.window.document.querySelector('#thread .qbar.conf');
    [...p.window.document.querySelectorAll<HTMLButtonElement>('.qbar .qact')]
      .find((b) => b.textContent === 'Send now')
      ?.click();
    assert.equal(armed(), true, 'armed');

    newDraft(p);
    const groups = [groupView({ sessions: [cardView({ pid: thr.pid })] })];
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: thr }));
    assert.equal(armed(), false, 'reopened unarmed');
    assert.ok(
      [...p.window.document.querySelectorAll('.qbar .qact')].some(
        (b) => b.textContent === 'Send now'
      ),
      'and back to offering it'
    );
  });

  it('says what an image-only held message is carrying, rather than drawing blank', (t) => {
    // A paste with no prose is a legal send: `panel.send` takes it as long as
    // there are blocks. The row has no text to quote, and the count is all this
    // side has — the bytes stay in the window that holds the pipe.
    const p = openThread(
      t,
      threadView({ status: 'busy', queued: [{ id: 'q1', text: '', images: 2 }] })
    );
    const turn = p.window.document.querySelector('#thread .outbox .turn.queued');
    assert.ok(turn);
    assert.equal(turn?.querySelector('.body p, .body ul, .body pre'), null, 'nothing to quote');
    assert.equal(turn?.querySelector('.qshots')?.textContent, '2 images');
  });

  /**
   * The outbox says the agent has your message and has not taken it. On an idle
   * session that is false: `statusOf` and `canDrain` agree, and a child that
   * exits empties `queued` outright, so an idle thread holding anything is
   * holding it behind one of *our* latches for the length of one git spawn.
   * Drawn amber, a message already on its way reads as one the agent is
   * sitting on. Every scenario above this one is `busy`, which is how the
   * block's premise could quietly stop being true.
   */
  it('draws an idle session’s held message as sent rather than queued', (t) => {
    const p = openThread(
      t,
      threadView({ status: 'idle', queued: [{ id: 'q1', text: 'ship it' }] })
    );
    assert.equal(p.window.document.querySelector('#thread .outbox'), null, 'no amber block');
    const turn = p.window.document.querySelector('#thread .turn.user.sending');
    assert.equal(turn?.querySelector('.body')?.textContent, 'ship it');
    // The whole point of the rail: no `queued` class, so nothing paints amber
    // over it and no row offers a Dismiss for a message already being written.
    assert.equal(p.window.document.querySelector('#thread .turn.queued'), null);
    assert.equal(p.window.document.querySelector('#thread .qbar'), null);
    // A turn has been asked for and nothing has come back, which is what the
    // dots say. The block used to carry that reading in its own words.
    assert.ok(p.window.document.querySelector('#thread .turn .working'), 'no dots');
  });

  it('keeps the block for a busy session, so the gate is not “never draw”', (t) => {
    const p = openThread(
      t,
      threadView({ status: 'busy', queued: [{ id: 'q1', text: 'ship it' }] })
    );
    assert.ok(p.window.document.querySelector('#thread .outbox .turn.queued'));
    assert.match(
      p.window.document.querySelector('#thread .qbar .lbl')?.textContent ?? '',
      /^1 held/
    );
  });

  it('keeps the block for a second idle-held row, which is one behind a wall', (t) => {
    // Idle does not mean "all of this is going out". `mergeQueued` stops at a
    // walled entry and releases only the run in front of it, so a second row on
    // an idle thread is never one the drain is writing — and telling the reader
    // it was sent is the same lie the amber block used to tell about the first
    // one. The rule here is the count and nothing else: `QueuedView` carries no
    // `command`, so the view cannot see a wall and does not need to. The
    // `/effort` text is what the host's own walled row holds, not what makes
    // this one count as two.
    const p = openThread(
      t,
      threadView({
        status: 'idle',
        queued: [
          { id: 'a', text: 'mine' },
          { id: 'b', text: '/effort high' }
        ]
      })
    );
    assert.ok(p.window.document.querySelector('#thread .outbox'), 'the block still stands');
    assert.equal(p.window.document.querySelectorAll('#thread .outbox .turn.queued').length, 2);
    assert.equal(p.window.document.querySelector('#thread .turn.user.sending'), null);
  });

  it('drops a send-now confirm when the block it was armed in goes', (t) => {
    // The confirm used to die with an empty queue, which stopped being the same
    // thing as dying with its block. Left standing it comes back armed the
    // moment the next turn opens — "Stop turn & send?" about a turn nobody had
    // in front of them when they pressed. `composer.ts` states the same rule
    // for the arming slot next door.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const one = [{ id: 'a', text: 'one' }];
    const p = openThread(t, threadView({ status: 'busy', queued: one }));
    const armed = (): boolean => !!p.window.document.querySelector('#thread .qbar.conf');
    [...p.window.document.querySelectorAll<HTMLButtonElement>('.qbar .qact')]
      .find((b) => b.textContent === 'Send now')
      ?.click();
    assert.equal(armed(), true, 'armed');

    // The turn ends and the drain takes that row: the block goes with it.
    p.push(stateMessage(groups, { thread: threadView({ status: 'idle', queued: one }) }));
    assert.equal(p.window.document.querySelector('#thread .outbox'), null);

    // A turn opens with the row still held, and the block comes back unarmed.
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: one }) }));
    assert.ok(p.window.document.querySelector('#thread .outbox'), 'the block is back');
    assert.equal(armed(), false, 'a confirm outlived its block');
  });

  it('keeps the block for a row waiting behind a turn already released', (t) => {
    // `dequeueHead` moves the head into `sending` and does **not** set
    // `running`, so between our write and the CLI's first frame the thread is
    // idle with the next turn's message still queued. One row, and still not
    // one the drain is writing: `sending` is what says so.
    const p = openThread(
      t,
      threadView({
        status: 'idle',
        sending: [{ id: 'a', text: 'mine' }],
        queued: [{ id: 'b', text: 'behind it' }]
      })
    );
    assert.ok(p.window.document.querySelector('#thread .outbox .turn.queued'));
    assert.equal(
      p.window.document.querySelector('#thread .turn.user.sending .body')?.textContent,
      'mine',
      'the released turn is the only one drawn as sent'
    );
  });

  it('still says what an idle-held image-only message is carrying', (t) => {
    const p = openThread(
      t,
      threadView({ status: 'idle', queued: [{ id: 'q1', text: '', images: 2 }] })
    );
    const turn = p.window.document.querySelector('#thread .turn.user.sending');
    assert.ok(turn);
    assert.equal(turn?.querySelector('.body p, .body ul, .body pre'), null, 'nothing to quote');
    assert.equal(turn?.querySelector('.qshots')?.textContent, '2 images');
  });

  it('names the author of an idle-held row nobody at this keyboard wrote', (t) => {
    // The rail and the crumb are what the busy block already draws for a peer's
    // row, and they are the reader's only account of who wrote it. Losing them
    // to the new rendering would be the same bug the outbox already fixed once.
    const p = openThread(
      t,
      threadView({
        status: 'idle',
        queued: [{ id: 'b', text: 'take this one', from: 'sess-abcdef01' }]
      })
    );
    const turn = p.window.document.querySelector('#thread .turn.user.peer.sending');
    assert.equal(turn?.querySelector('.body')?.textContent, 'take this one');
    assert.equal(turn?.querySelector('.who .attr')?.textContent, 'session abcdef01');
  });

  it('draws each message of a merged delivery as its own sending row, under its author', (t) => {
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();

    const sending = [
      { id: 'p', text: 'from a peer', from: 'sess-abcdef12' },
      { id: 'w', text: 'All 1 finished.', role: 'wait' as const },
      { id: 'a', text: 'and mine' }
    ];
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', sending }) }));
    const rows = [...p.window.document.querySelectorAll('#thread .turn.sending')];
    assert.deepEqual(
      rows.map((row) => [
        row.querySelector('.who')?.childNodes[0]?.textContent,
        row.querySelector('.body')?.textContent
      ]),
      [
        ['peer', 'from a peer'],
        ['wait', 'All 1 finished.'],
        ['you', 'and mine']
      ]
    );
    assert.ok(!p.window.document.querySelector('#thread')?.textContent?.includes('<squadron'));

    // Every row retired: the host sends no list at all, and nothing is left
    // waiting on a reply that has already come.
    const turns: ExchangeView[] = [
      {
        role: 'user',
        text: 'from a peer',
        from: 'sess-abcdef12',
        blocks: [{ prose: 'from a peer' }]
      },
      { role: 'wait', text: 'All 1 finished.', blocks: [{ html: '<p>All 1 finished.</p>' }] },
      { role: 'user', text: 'and mine', blocks: [{ prose: 'and mine' }] },
      { role: 'assistant', text: 'read all three', blocks: [{ html: '<p>read all three</p>' }] }
    ];
    p.push(stateMessage(groups, { thread: threadView({ status: 'idle', exchanges: turns }) }));
    assert.equal(p.window.document.querySelector('#thread .turn.sending'), null);
    assert.equal(p.window.document.querySelector('#thread .working'), null);
  });

  it('names the author of an outbox row nobody at this keyboard wrote', (t) => {
    // A resolution and a peer's message are held and drained like any other
    // send, and neither is the reader's. Drawn as theirs, the label is wrong
    // and the message sits in the row with it. Both were, until this.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          queued: [{ id: 'b', text: 'take this one', from: 'sess-abcdef01' }],
          sending: [{ id: 'a', text: 'All 2 of them finished.', role: 'wait' }]
        })
      })
    );

    const woke = p.window.document.querySelector('#thread .turn.sending');
    assert.equal(woke?.querySelector('.who')?.textContent, 'wait');
    assert.equal(woke?.querySelector('.body')?.textContent, 'All 2 of them finished.');

    const peer = p.window.document.querySelector('#thread .turn.queued');
    assert.match(peer?.querySelector('.who')?.textContent ?? '', /^peer/);
    assert.equal(peer?.querySelector('.attr')?.textContent, 'session abcdef01');
    assert.equal(peer?.querySelector('.body')?.textContent, 'take this one');
  });
});

describe('a Send now under way', () => {
  const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
  const two = [
    { id: 'a', text: 'one' },
    { id: 'b', text: 'two' }
  ];
  const doc = (p: Panel): Document => p.window.document;
  const press = (p: Panel, label: string): void => {
    const button = [...doc(p).querySelectorAll<HTMLButtonElement>('.qbar .qact')].find(
      (b) => b.textContent === label
    );
    assert.ok(button, `no ${label}`);
    button.click();
  };
  const confirm = (p: Panel): void => {
    press(p, 'Send now');
    press(p, 'Confirm');
  };
  const label = (p: Panel): string => doc(p).querySelector('#thread .qbar .lbl')?.textContent ?? '';
  const sending = (p: Panel): boolean => !!doc(p).querySelector('#thread .outbox.sending');
  const replied = (p: Panel): void =>
    p.push({ type: 'sendNowResult', pid: 101, startedAt: threadView().startedAt });

  it('says Sending at once on Confirm, with no button left to press', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    confirm(p);
    assert.ok(sending(p), 'the block is .outbox.sending');
    assert.ok(doc(p).querySelector('#thread .qbar.sending'));
    assert.match(label(p), /^Sending all 2 · stopping the turn/);
    assert.equal(doc(p).querySelectorAll('#thread .qbar .qact').length, 0, 'a button survived');
    assert.equal(doc(p).querySelectorAll('#thread .outbox .qact').length, 0, 'a Dismiss survived');
    const tags = [...doc(p).querySelectorAll('#thread .outbox .turn.queued .tag')].map(
      (tag) => tag.textContent
    );
    assert.deepEqual(tags, ['sending', 'sending']);
  });

  it('offers Send now again once Sending has stood for 3 seconds', (t) => {
    // The way out of an interrupt the CLI acknowledges and never closes:
    // pressing again drops a write it never took (human decision, 2026-12-22).
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    Object.defineProperty(p.window.performance, 'now', { value: () => Date.now() });
    confirm(p);
    p.push(
      stateMessage(groups, { thread: threadView({ status: 'busy', queued: two, sendingNow: 2 }) })
    );
    replied(p);
    t.mock.timers.tick(2999);
    assert.equal(doc(p).querySelectorAll('#thread .qbar .qact').length, 0, 'offered too soon');
    t.mock.timers.tick(1);
    assert.ok(sending(p), 'still says Sending');
    const before = p.posted.length;
    press(p, 'Send now');
    assert.equal(p.posted.length, before + 1, 'no second confirm before the retry');
    assert.deepEqual(assertedMessageBody(p.posted.at(-1)), { type: 'sendNow', pid: 101 });
    assert.equal(doc(p).querySelectorAll('#thread .qbar .qact').length, 0, 'the clock restarts');
  });

  it('starts the retry clock again for the next Send now', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    Object.defineProperty(p.window.performance, 'now', { value: () => Date.now() });
    confirm(p);
    replied(p);
    t.mock.timers.tick(5000);
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: two }) }));
    confirm(p);
    assert.equal(doc(p).querySelectorAll('#thread .qbar .qact').length, 0, 'an old clock carried');
  });

  it('says Sending for one row without a count', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] }));
    confirm(p);
    assert.match(label(p), /^Sending · stopping the turn/);
  });

  it('keeps the block when the turn stops and one row is left to go', (t) => {
    // Idle with one row is the `draining` reading, which draws the row as a
    // sent turn. While the send is under way the block holds instead, so the
    // row does not jump out of it and back before it lands.
    const p = openThread(t, threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] }));
    confirm(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'idle', queued: [{ id: 'a', text: 'one' }], sendingNow: 1 })
      })
    );
    assert.ok(sending(p));
    assert.match(label(p), /^Sending/);
    assert.doesNotMatch(label(p), /stopping the turn/, 'nothing left to stop');
    assert.equal(doc(p).querySelector('#thread .turn.user.sending'), null);
  });

  it('holds on the host’s word after the reply, and gives up when the host stops saying it', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    confirm(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', queued: two, sendingNow: 2 })
      })
    );
    replied(p);
    assert.ok(sending(p), 'the host still says it is under way');
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: two }) }));
    assert.equal(sending(p), false, 'the host gave the send up');
    assert.match(label(p), /^2 held/);
    assert.ok(
      [...doc(p).querySelectorAll('#thread .qbar .qact')].some((b) => b.textContent === 'Send now')
    );
  });

  it('says how many are going when a wall keeps the rest back', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    confirm(p);
    p.push(
      stateMessage(groups, { thread: threadView({ status: 'busy', queued: two, sendingNow: 1 }) })
    );
    assert.match(label(p), /^Sending 1 of 2/);
    const tags = [...doc(p).querySelectorAll('#thread .outbox .turn.queued .tag')].map(
      (tag) => tag.textContent
    );
    assert.deepEqual(tags, ['sending', 'queued']);
  });

  it('falls back to held once the reply comes with nothing under way', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    confirm(p);
    replied(p);
    assert.equal(sending(p), false);
    assert.match(label(p), /^2 held/);
  });

  it('goes with the queue once the drain has taken it', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    confirm(p);
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: [] }) }));
    assert.equal(doc(p).querySelector('#thread .outbox'), null);
  });

  it('takes a reader who scrolled up back to the end on Confirm', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    const thread = doc(p).getElementById('thread');
    assert.ok(thread);
    Object.defineProperty(thread, 'scrollHeight', { value: 5000, configurable: true });
    thread.scrollTop = 100;
    thread.dispatchEvent(new p.window.Event('scroll'));
    confirm(p);
    assert.equal(
      thread.scrollTop,
      5000 - thread.clientHeight,
      'Confirm left the reader up the thread'
    );
  });
});

describe('a held message landing in the thread', () => {
  const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
  const said = (text: string): ExchangeView => ({
    role: 'user',
    text,
    at: Date.now(),
    blocks: [{ prose: text }]
  });

  /** jsdom has no WAAPI and lays nothing out: record each call, and stand
   *  every held row 300px below where the turns land. */
  type Call = { node: Element; frames: Keyframe[]; timing: KeyframeAnimationOptions };
  function motion(p: Panel): Call[] {
    const calls: Call[] = [];
    const proto = p.window.Element.prototype as unknown as {
      animate: (frames: Keyframe[], timing: KeyframeAnimationOptions) => Partial<Animation>;
      getBoundingClientRect: () => DOMRect;
    };
    proto.animate = function (this: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) {
      calls.push({ node: this, frames, timing });
      return { onfinish: null, oncancel: null };
    };
    proto.getBoundingClientRect = function (this: Element) {
      const top = this.closest('.outbox') ? 400 : 100;
      return { left: 20, top, width: 300, height: 20, right: 320, bottom: top + 20 } as DOMRect;
    };
    return calls;
  }

  it('moves each row’s words to the turn that replaced it, and keeps the thread’s children its own', (t) => {
    const two = [
      { id: 'a', text: 'one' },
      { id: 'b', text: 'two' }
    ];
    const p = openThread(
      t,
      threadView({ status: 'busy', queued: two, exchanges: [said('first')] })
    );
    const calls = motion(p);
    const thread = p.window.document.getElementById('thread');
    assert.ok(thread);
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          queued: [],
          exchanges: [said('first'), said('one'), said('two')]
        })
      })
    );
    const shifted = calls.filter(({ frames }) =>
      String(frames[0]?.transform ?? '').includes('300px')
    );
    // The words move, not the whole turn; the tag over them travels too.
    const words = shifted.filter(({ node }) => node.matches('.flier'));
    assert.deepEqual(
      words.map(({ node }) => node.textContent),
      ['one', 'two'],
      'each row lands on its own turn, in order'
    );
    assert.equal(shifted.length - words.length, 2, 'one travelling tag per turn');
    assert.equal(p.window.document.querySelectorAll('#thread .flytag').length, 2);
    assert.ok(p.window.document.querySelector('#threadwrap > .qghost'), 'the bar fades in place');
    assert.equal(thread.querySelector('.qghost'), null, 'a ghost inside #thread shifts its keys');
    assert.equal(thread.querySelector('.outbox'), null);
  });

  it('moves every paragraph of every row together', (t) => {
    const two = [
      { id: 'a', text: 'one\n\nmore' },
      { id: 'b', text: 'two' }
    ];
    const p = openThread(t, threadView({ status: 'busy', queued: two }));
    const calls = motion(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          queued: [],
          exchanges: [said('one\n\nmore'), said('two')]
        })
      })
    );
    const words = calls.filter(
      ({ node, frames }) => node.matches('.flier') && frames[0]?.transform
    );
    assert.deepEqual(
      words.map(({ node }) => [...node.querySelectorAll('p')].map((part) => part.textContent)),
      [['one', 'more'], ['two']]
    );
    assert.equal(new Set(words.map(({ frames }) => frames[0]?.transform)).size, 1);
    assert.deepEqual(
      words.map(({ timing }) => timing.delay ?? 0),
      [0, 0],
      'the rows left one after another'
    );
  });

  it('stays with a drained row the transcript replaces on the way', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] }));
    motion(p);
    const doc = p.window.document;
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', queued: [], sending: [{ id: 'a', text: 'one' }] })
      })
    );
    const flier = doc.querySelector('.flier');
    assert.ok(flier, 'the row did not fly');
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', queued: [], exchanges: [said('one')] })
      })
    );
    assert.equal(doc.querySelector('.flier'), flier, 'the words jumped to the end');
  });

  it('drops an armed Send now with the last row the host held', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] }));
    const doc = p.window.document;
    [...doc.querySelectorAll<HTMLElement>('.qbar .qact')]
      .find((button) => button.textContent === 'Send now')
      ?.click();
    assert.ok(doc.querySelector('.qbar.conf'));
    importComposer(p, 'two');
    enter(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', queued: [], exchanges: [said('one')] })
      })
    );
    assert.ok(doc.querySelector('.outbox [data-operation-id]'));
    assert.equal(doc.querySelector('.qbar.conf'), null, 'asked about a row nobody holds');
  });

  it('moves nothing when no held row left', (t) => {
    const p = openThread(t, threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }] }));
    const calls = motion(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', queued: [{ id: 'a', text: 'one' }], sendingNow: 1 })
      })
    );
    assert.equal(calls.length, 0);
  });
});
