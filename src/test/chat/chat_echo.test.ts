import * as assert from 'node:assert/strict';
import * as send from '../../core/coordination/send';
import * as views from '../../ui/views';
import * as viewsHelpers from '../views_helpers';
import { describe, it } from 'node:test';
import {
  cardView,
  enter,
  groupView,
  openPanel,
  stateMessage,
  threadView,
  composerKey,
  importComposer,
  type Panel
} from '../harness';
import { settledTurn, sonnetPick, userTurnBody } from './chat_helpers';

describe('a send handing over to its turn', () => {
  for (const delay of [0, 6000]) {
    it(`lets a typed skill settle the echo after a ${delay} ms fixture delay`, (t) => {
      let now = Date.now();
      t.mock.method(Date, 'now', () => now);
      // Sent from the composer, `/simplify` never comes back as a user turn. Left
      // to the grace timer the echo would hang under its own chip and then vanish.
      const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
      const p = openPanel(t);
      now += delay;
      p.push(stateMessage(groups));
      p.window.document.querySelector<HTMLElement>('.card')?.click();
      p.push(stateMessage(groups, { thread: threadView({ exchanges: [] }) }));

      importComposer(p, '/simplify');
      composerKey(p, 'Enter');
      assert.ok(p.window.document.querySelector('#thread .turn.sending'), 'no echo was shown');

      p.push(
        stateMessage(groups, {
          thread: threadView({ exchanges: [{ mark: 'skill', skill: 'simplify', by: 'you' }] })
        })
      );
      assert.equal(p.window.document.querySelector('#thread .turn.sending'), null);
      assert.equal(
        p.window.document.querySelector('#thread .turn.skill .cmd')?.textContent,
        '/simplify'
      );
    });
  }

  it('settles the echo of a built-in command, arguments and all', (t) => {
    // `/model haiku` is marked by name alone — the CLI writes the name in one
    // entry and the arguments in another — so the echo cannot be matched whole
    // against the chip. Left unsettled it sits, with the working dots under it,
    // for the full grace beneath an answer already on screen.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: threadView({ exchanges: [] }) }));

    importComposer(p, '/model haiku');
    enter(p);
    assert.ok(p.window.document.querySelector('#thread .turn.sending'), 'no echo was shown');

    p.push(
      stateMessage(groups, {
        thread: threadView({
          exchanges: [
            { mark: 'skill', skill: 'model', by: 'you' },
            {
              role: 'cli',
              local: true,
              text: 'Set model to Haiku 4.5',
              blocks: [{ html: '<p>Set model to Haiku 4.5</p>' }],
              at: p.window.Date.now()
            }
          ]
        })
      })
    );
    assert.equal(p.window.document.querySelector('#thread .turn.sending'), null);
    assert.equal(p.window.document.querySelector('#thread .working'), null);
  });

  it('does not settle prose on a command chip that landed beside it', (t) => {
    // The chip names the command that produced it. Prose asks for a turn, and a
    // command answered in the same breath says nothing about it.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: threadView({ exchanges: [] }) }));

    importComposer(p, 'what does this do?');
    enter(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ exchanges: [{ mark: 'skill', skill: 'model', by: 'you' }] })
      })
    );
    assert.ok(p.window.document.querySelector('#thread .turn.sending'), 'the echo was given up');
  });

  it('retires a drained message from the outbox as the transcript takes it', (t) => {
    // The drain writes the head of the outbox and pops it. The panel sees both
    // halves — one fewer held, one more turn — and the row has to leave with
    // its message rather than the outbox keeping a copy beside the turn.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();

    const oneText =
      'one\n\nIncoming files\n```text\n{"conversation":"original-a","message":"correlation-a","omitted":2}\n\'/installed path/squadron-fetch-file\' --conversation-id original-a --message-id correlation-a --file-id file-a\n```';
    const twoText =
      'two\n\nIncoming files\n```text\n{"conversation":"original-b","message":"correlation-b","omitted":0}\n\'/installed path/squadron-fetch-file\' --conversation-id original-b --message-id correlation-b --file-id file-b\n```';
    const first = { id: 'a', text: oneText };
    const second = { id: 'b', text: twoText };
    const held = [first, second];
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: held }) }));
    assert.equal(p.window.document.querySelectorAll('#thread .outbox .turn.queued').length, 2);

    // First drained: gone from the outbox, back as the turn the CLI wrote down.
    const one: ExchangeView = { role: 'user', text: oneText, blocks: [{ prose: oneText }] };
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', exchanges: [one], queued: [second] })
      })
    );
    const rows = p.window.document.querySelectorAll('#thread .outbox .turn.queued');
    assert.equal(rows.length, 1, 'one held after the drain');
    assert.equal(rows[0]?.querySelector('.body')?.textContent?.includes('correlation-b'), true);
    assert.match(
      p.window.document.querySelector('#thread .qbar .lbl')?.textContent ?? '',
      /^1 held/
    );
    const settled = [
      ...p.window.document.querySelectorAll('#thread .turn.user:not(.queued) .body')
    ].at(-1);
    assert.ok(settled?.textContent?.includes('correlation-a'));
    assert.equal(settled?.textContent?.includes('correlation-b'), false);
    assert.equal(rows[0]?.querySelector('img'), null);

    // Emptied: no rail, no subheader — the block goes with its last message.
    const two: ExchangeView = { role: 'user', text: twoText, blocks: [{ prose: twoText }] };
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', exchanges: [one, two], queued: [] })
      })
    );
    assert.equal(p.window.document.querySelector('#thread .outbox'), null);
    assert.equal(p.window.document.querySelectorAll('#thread .turn.queued').length, 0);
  });

  it('keeps a drained message on screen while the transcript catches up', (t) => {
    // The gap between the two halves above: the row leaves the outbox on our
    // write and the CLI's copy of it arrives a poll later, and the message the
    // reader queued used to be on screen nowhere in between.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();

    const held = { id: 'a', text: 'one' };
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', queued: [held] }) }));
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', sending: [held] }) }));
    assert.equal(p.window.document.querySelector('#thread .outbox'), null);
    const echo = p.window.document.querySelector('#thread .turn.user.sending');
    assert.equal(echo?.querySelector('.body')?.textContent, 'one');

    // And leaves when the turn does arrive — the host stops sending it.
    const one: ExchangeView = { role: 'user', text: 'one', blocks: [{ prose: 'one' }] };
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy', exchanges: [one] }) }));
    assert.equal(p.window.document.querySelector('#thread .turn.user.sending'), null);
    assert.equal(
      [...p.window.document.querySelectorAll('#thread .turn.user .body')].at(-1)?.textContent,
      'one'
    );
  });

  it('keeps identical sending messages visible until their own authors are recorded', (t) => {
    const groups = [groupView({ sessions: [cardView({ pid: 101, startedAt: 0 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    const parts = [
      { id: 'p', text: send.wrapMessage('done', 'peer-a') },
      { id: 'q', text: send.wrapMessage('done', 'peer-b') },
      { id: 'u', text: 'done' }
    ];
    const inFlight = {
      id: 'p+q+u',
      text: parts.map((part) => part.text).join('\n\n'),
      queuedAt: 5_000,
      parts
    };
    const exchanges: ExchangeView[] = [];
    for (const [from, remaining] of [
      ['peer-b', ['peer-a', 'you']],
      ['peer-a', ['you']],
      [undefined, []]
    ] as const) {
      exchanges.push({
        role: 'user',
        text: 'done',
        from,
        at: 6_000,
        blocks: [{ prose: 'done' }]
      });
      const thread = views.toThread(viewsHelpers.session({ pid: 101, status: 'busy' }), {
        reachable: true,
        exchanges,
        inFlight
      });
      p.push(stateMessage(groups, { thread }));
      const rows = [...p.window.document.querySelectorAll('#thread .turn.sending')];
      assert.deepEqual(
        rows.map(
          (row) =>
            row.querySelector('.who .attr')?.textContent ??
            row.querySelector('.who')?.childNodes[0]?.textContent
        ),
        remaining
      );
    }
    p.push(
      stateMessage(groups, {
        thread: views.toThread(viewsHelpers.session({ pid: 101, status: 'idle' }), {
          reachable: true,
          exchanges,
          inFlight
        })
      })
    );
    assert.equal(p.window.document.querySelector('#thread .working'), null);
  });

  it('draws one bubble when both echoes describe the same message', (t) => {
    // An idle send is drained within a beat of being enqueued, so the composer's own
    // echo and the host's can be standing over one message at once.
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: threadView({ status: 'idle' }) }));

    importComposer(p, 'ship it');
    enter(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', sending: [{ id: 'a', text: 'ship it' }] })
      })
    );
    assert.equal(p.window.document.querySelectorAll('#thread .turn.user.sending').length, 1);
  });

  it('keeps the echo’s look when the transcript replaces it', (t) => {
    const typed = `see **x**\n\n- one\n- two\n\nask ${sonnetPick}`;
    const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
    const p = openPanel(t);
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: threadView({ status: 'busy' }) }));
    importComposer(p, typed);
    enter(p);
    const echo = p.window.document.querySelector('#thread .turn.sending .body')?.innerHTML;
    assert.ok(echo?.includes('<strong>'), 'the echo was not formatted');

    p.push(stateMessage(groups, { thread: threadView({ exchanges: [settledTurn(typed)] }) }));
    assert.equal(p.window.document.querySelector('#thread .turn.sending'), null);
    assert.equal(userTurnBody(p)?.innerHTML, echo);
  });
});

describe('a send leaving the box', () => {
  const groups = [groupView({ sessions: [cardView({ pid: 101 })] })];
  const said = (text: string): ExchangeView => ({ role: 'user', text, blocks: [{ prose: text }] });

  type Flight = { node: Element; frames: Keyframe[]; finish: () => void };

  /** WAAPI recorded, and the composer standing 300px under every thread turn. */
  function motion(p: Panel): Flight[] {
    const flights: Flight[] = [];
    const proto = p.window.Element.prototype as unknown as {
      animate: (frames: Keyframe[]) => Partial<Animation>;
      getBoundingClientRect: () => DOMRect;
    };
    proto.animate = function (this: Element, frames: Keyframe[]) {
      const flight: Partial<Animation> = {
        onfinish: null,
        oncancel: null,
        cancel(): void {
          flight.oncancel?.call(flight as Animation, {} as AnimationPlaybackEvent);
        }
      };
      flights.push({
        node: this,
        frames,
        finish: (): void => {
          flight.onfinish?.call(flight as Animation, {} as AnimationPlaybackEvent);
        }
      });
      return flight;
    };
    proto.getBoundingClientRect = function (this: Element) {
      // The box stands tall while it holds words; the thread's turns stack up
      // from its end, 20px each, so an append moves every one above it.
      const writing = this.matches('.compose-writing');
      const typed = !!this.querySelector('.ProseMirror')?.textContent?.trim();
      const height = writing && typed ? 80 : writing ? 29 : 20;
      const row = this.closest('#thread > *');
      let after = 0;
      for (let next = row?.nextElementSibling; next; next = next.nextElementSibling) after++;
      const top = this.closest('#input') ? 400 : 100 - after * 20;
      return { left: 20, top, width: 300, height, right: 320, bottom: top + height } as DOMRect;
    };
    return flights;
  }

  const on = (flights: Flight[], node: Element | null | undefined): Flight[] =>
    flights.filter((flight) => flight.node === node);

  function open(p: Panel): void {
    p.push(stateMessage(groups));
    p.window.document.querySelector<HTMLElement>('.card')?.click();
    p.push(stateMessage(groups, { thread: threadView({ exchanges: [said('earlier')] }) }));
  }

  it('flies the words from the box to their echo, which shows once they land', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    const echo = doc.querySelector<HTMLElement>('#thread .turn.sending .body');
    assert.ok(echo, 'no echo');
    const words = echo.firstElementChild as HTMLElement | null;
    assert.ok(words);
    const clone = doc.querySelector<HTMLElement>('body > .aloft.flier');
    assert.ok(clone, 'no copy of the words over the dock');
    assert.equal(clone.textContent, 'look at the parser');
    const travel = flights.find(({ node }) => node === clone);
    // The echo stands one row above the dots it raised: 400 − 80.
    assert.match(String(travel?.frames[0]?.transform), /translate\(0px, 320px\)/);
    assert.equal(words.style.visibility, 'hidden', 'two copies of the words on screen');
    travel?.finish();
    assert.equal(words.style.visibility, '');
    assert.equal(clone.isConnected, false, 'the copy outlived its flight');
  });

  it('closes the box behind the words and fades its placeholder in after them', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    const close = on(flights, doc.querySelector('#composer .compose-writing'))[0];
    assert.ok(close, 'the box snapped shut');
    assert.deepEqual(
      Array.from(close.frames, (frame) => frame.height),
      ['80px', '29px']
    );
    const ghost = on(flights, doc.querySelector('#composer .hintghost'))[0];
    assert.ok(ghost, 'the placeholder popped in under the words');
    assert.deepEqual(
      Array.from(ghost.frames, (frame) => frame.opacity),
      [0, 1]
    );
  });

  it('slides the turns already there up by what the send added', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    const doc = p.window.document;
    const earlier = [...doc.querySelectorAll<HTMLElement>('#thread > .turn.user')].at(-1);
    assert.ok(earlier);
    importComposer(p, 'look at the parser');
    enter(p);
    // The echo and its dots: two rows of 20px.
    const slide = on(flights, earlier).find((flight) =>
      String(flight.frames[0]?.transform).startsWith('translateY')
    );
    assert.equal(slide?.frames[0]?.transform, 'translateY(40px)', 'the thread jumped');
    const dots = doc.querySelector('#thread .working')?.closest('#thread > *');
    assert.ok(on(flights, dots).length, 'the dots came in before the words landed');
  });

  it('crossfades the echo and moves nothing under reduced motion', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    p.window.matchMedia = ((query: string) => ({
      matches: query.includes('reduce')
    })) as unknown as typeof p.window.matchMedia;
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    assert.equal(doc.querySelector('.flier'), null);
    const echo = doc.querySelector('#thread .turn.sending');
    assert.deepEqual(
      flights.map(({ node }) => node),
      [echo],
      'something moved besides the crossfade'
    );
  });

  it('brightens the transcript’s turn where the echo stood', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ exchanges: [said('earlier'), said('look at the parser')] })
      })
    );
    const doc = p.window.document;
    const turn = [...doc.querySelectorAll<HTMLElement>('#thread > .turn.user')].at(-1);
    assert.ok(turn && !turn.matches('.sending'), 'the transcript did not take over');
    const settle = on(flights, turn.querySelector('.body'));
    assert.deepEqual(
      settle.map(({ frames }) => Array.from(frames, (frame) => frame.opacity)),
      [[0.5, 1]],
      'the turn popped in at full strength'
    );
  });

  it('lands the copy at once when the echo is rebuilt under it', (t) => {
    // The transcript's turn taking over mid-flight: its words are visible, so
    // a copy still flying would be the second one on screen.
    const p = openPanel(t);
    open(p);
    motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    assert.ok(doc.querySelector('body > .flier'), 'no flight to interrupt');
    p.push(
      stateMessage(groups, {
        thread: threadView({ exchanges: [said('earlier'), said('look at the parser')] })
      })
    );
    assert.equal(doc.querySelector('.flier'), null, 'the copy flew on over its turn');
    const shown = [...doc.querySelectorAll<HTMLElement>('#thread .turn .body > *')].filter(
      (node) => node.style.visibility === 'hidden'
    );
    assert.deepEqual(shown, [], 'words left hidden');
  });

  it('flies nothing to a turn outside the thread’s view', (t) => {
    // Full history keeps the reader at the top while the echo draws at the end.
    const p = openPanel(t);
    open(p);
    motion(p);
    const thread = p.window.document.getElementById('thread');
    assert.ok(thread);
    thread.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 50, right: 300, bottom: 50 }) as DOMRect;
    importComposer(p, 'look at the parser');
    enter(p);
    assert.equal(p.window.document.querySelector('.flier'), null);
  });

  it('moves nothing where WAAPI is missing', (t) => {
    const p = openPanel(t);
    open(p);
    importComposer(p, 'look at the parser');
    enter(p);
    assert.equal(p.window.document.querySelector('.flier'), null);
    assert.ok(p.window.document.querySelector('#thread .turn.sending'), 'the echo still draws');
  });

  it('takes a reader who scrolled up back to the end', (t) => {
    const p = openPanel(t);
    open(p);
    const thread = p.window.document.getElementById('thread');
    assert.ok(thread);
    Object.defineProperty(thread, 'scrollHeight', { value: 5000, configurable: true });
    thread.scrollTop = 100;
    thread.dispatchEvent(new p.window.Event('scroll'));
    importComposer(p, 'look at the parser');
    enter(p);
    assert.equal(
      thread.scrollTop,
      5000 - thread.clientHeight,
      'the send left the reader up the thread'
    );
  });
});
