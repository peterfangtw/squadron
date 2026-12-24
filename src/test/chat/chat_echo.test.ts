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
  pasteComposer,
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
      ['peer-b', ['session peer-a', 'you']],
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
    p.push(stateMessage(groups, { thread: threadView() }));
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
  function motion(p: Panel, gap = 0): Flight[] {
    const flights: Flight[] = [];
    const proto = p.window.Element.prototype as unknown as {
      animate: (frames: Keyframe[]) => Partial<Animation>;
      getBoundingClientRect: () => DOMRect;
    };
    proto.animate = function (this: Element, frames: Keyframe[]) {
      const flight: Partial<Animation> = {
        onfinish: null,
        oncancel: null,
        // A frame later, as Chromium does it: nothing may lean on it.
        cancel(): void {
          setImmediate(() => {
            flight.oncancel?.call(flight as Animation, {} as AnimationPlaybackEvent);
          });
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
      if (this.id === 'thread')
        return { left: 0, top: -400, width: 340, height: 700, right: 340, bottom: 300 } as DOMRect;
      const writing = this.matches('.compose-writing');
      const typed = !!this.querySelector('.ProseMirror')?.textContent?.trim();
      const height = writing && typed ? 80 : writing ? 29 : 20;
      const row = this.closest('#thread > *');
      let after = 0;
      for (let next = row?.nextElementSibling; next; next = next.nextElementSibling) after++;
      const top = this.closest('#input') ? 400 : 100 - after * (20 + gap);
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
    const clone = doc.querySelector<HTMLElement>('body > .aloft .flier');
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

  it('flies every paragraph of a message as one', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'the parser\n\nline1\nline2');
    enter(p);
    const doc = p.window.document;
    const flier = doc.querySelector<HTMLElement>('.flier');
    assert.ok(flier);
    const parts = [...doc.querySelectorAll<HTMLElement>('#thread .turn.sending .body > *')];
    assert.equal(parts.length, 2);
    assert.deepEqual(
      [...flier.querySelectorAll('.body > *')].map((node) => node.textContent),
      parts.map((node) => node.textContent)
    );
    assert.deepEqual(
      parts.map((node) => node.style.visibility),
      ['hidden', 'hidden'],
      'a paragraph stood at the end before the rest arrived'
    );
    on(flights, flier)[0]?.finish();
    assert.deepEqual(
      parts.map((node) => node.style.visibility),
      ['', '']
    );
  });

  it('slides the thread by what it moved, the gaps between turns included', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p, 14);
    const doc = p.window.document;
    const earlier = [...doc.querySelectorAll<HTMLElement>('#thread > .turn.user')].at(-1);
    importComposer(p, 'look at the parser');
    enter(p);
    assert.deepEqual(
      on(flights, earlier).map(({ frames }) => frames[0]?.transform),
      ['translateY(68px)'],
      'the thread jumped'
    );
  });

  it('sends behind a running turn straight to its queue row', (t) => {
    const p = openPanel(t);
    open(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', exchanges: [said('earlier')] })
      })
    );
    motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    const rows = (): Element[] => [...doc.querySelectorAll('#thread .outbox .turn.queued')];
    assert.deepEqual(
      rows().map((row) => row.querySelector('.body')?.textContent),
      ['look at the parser']
    );
    assert.equal(doc.querySelector('#thread .turn.sending'), null, 'drawn above the queue first');
    assert.match(String(doc.querySelector('.qbar .lbl')?.textContent), /^1 held/);
    const acts = (): string[] =>
      [...doc.querySelectorAll<HTMLElement>('#thread .outbox .qact')]
        .filter((button) => button.style.visibility !== 'hidden')
        .map((button) => button.textContent);
    assert.deepEqual(acts(), [], 'offered an act on a message the host does not hold yet');
    const flier = doc.querySelector('.flier');
    assert.ok(flier, 'the words did not fly to the row');

    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          exchanges: [said('earlier')],
          queued: [{ id: 'q1', text: 'look at the parser' }]
        })
      })
    );
    assert.equal(rows().length, 1, 'the row and its echo are one message');
    assert.equal((rows()[0] as HTMLElement).dataset.outboxId, 'q1');
    assert.deepEqual(acts(), ['Dismiss', 'Send now']);
    assert.equal(doc.querySelector('.flier'), flier, 'the host taking it cut the flight short');
    const words = rows()[0]?.querySelector<HTMLElement>('.body p');
    assert.equal(words?.style.visibility, 'hidden', 'two copies of the words on screen');
  });

  it('gives the thread its final size while the box closes', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    // The box closes by 51px, and an outbox parked at the thread's foot would
    // ride down with it.
    const wrap = on(flights, p.window.document.getElementById('threadwrap'))[0];
    assert.deepEqual(
      Array.from(wrap?.frames ?? [], (frame) => frame.marginBottom),
      ['-51px', '0px']
    );
  });

  it('keeps one copy on screen when its row moves under it', async (t) => {
    const p = openPanel(t);
    open(p);
    motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    const echo = doc.querySelector<HTMLElement>('#thread > .turn.sending');
    // A row more under the echo, which keeps its node.
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          exchanges: [said('earlier')],
          queued: [{ id: 'q1', text: 'something else' }]
        })
      })
    );
    assert.equal(echo?.isConnected, true);
    assert.equal(doc.querySelectorAll('.sky').length, 1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(doc.querySelectorAll('.sky').length, 1);
    assert.equal(
      echo.querySelector<HTMLElement>('.body p')?.style.visibility,
      'hidden',
      'the flight put down showed the words under the next copy'
    );
  });

  it('lands on time however often its row moves', (t) => {
    const p = openPanel(t);
    open(p);
    motion(p);
    let now = 1_000;
    p.window.performance.now = () => now;
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    for (let i = 0; i < 10; i++) {
      now += 60;
      p.push(
        stateMessage(groups, {
          thread: threadView({
            status: 'busy',
            exchanges: [said('earlier')],
            queued: i % 2 ? [] : [{ id: 'q1', text: 'something else' }]
          })
        })
      );
      if (i === 1) assert.ok(doc.querySelector('.flier'), 'put down before its time');
    }
    assert.equal(doc.querySelector('.flier'), null, 'every move started the flight again');
    const words = doc.querySelector<HTMLElement>('#thread > .turn.sending .body p');
    assert.equal(words?.style.visibility, '');
  });

  it('queues a send behind one the host has yet to answer for', (t) => {
    const p = openPanel(t);
    open(p);
    importComposer(p, 'one');
    enter(p);
    importComposer(p, 'two');
    enter(p);
    const doc = p.window.document;
    assert.equal(doc.querySelector('#thread > .turn.sending .body')?.textContent, 'one');
    assert.equal(doc.querySelector('#thread .outbox .turn .body')?.textContent, 'two');
  });

  it('keeps two sends of the same words on their own rows', (t) => {
    const p = openPanel(t);
    open(p);
    p.push(
      stateMessage(groups, { thread: threadView({ status: 'busy', exchanges: [said('earlier')] }) })
    );
    const flights = motion(p);
    for (let i = 0; i < 2; i++) {
      importComposer(p, 'yes');
      enter(p);
    }
    const doc = p.window.document;
    const fliers = [...doc.querySelectorAll('.flier')];
    assert.equal(fliers.length, 2);
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          exchanges: [said('earlier')],
          queued: [{ id: 'q1', text: 'yes' }]
        })
      })
    );
    // The first is the host's now and the second still an echo: landing the
    // first uncovers the host's row and no other.
    on(flights, fliers[0])[0]?.finish();
    const hidden = (row: string): string | undefined =>
      doc.querySelector<HTMLElement>(`.outbox ${row} .body p`)?.style.visibility;
    assert.equal(hidden('[data-outbox-id="q1"]'), '');
    assert.equal(hidden('[data-operation-id]'), 'hidden');
  });

  it('counts the images of a row the host has yet to take', async (t) => {
    const p = openPanel(t);
    open(p);
    p.push(
      stateMessage(groups, { thread: threadView({ status: 'busy', exchanges: [said('earlier')] }) })
    );
    pasteComposer(p, { files: [{ name: 'shot.png', type: 'image/png' }] });
    // The paste is read off the clipboard before it is a chip.
    await new Promise((resolve) => setTimeout(resolve, 50));
    enter(p);
    assert.equal(p.window.document.querySelector('.outbox .qshots')?.textContent, '1 image');
  });

  it('keeps an idle send a sent turn when the session goes busy with it', (t) => {
    const p = openPanel(t);
    open(p);
    importComposer(p, 'look at the parser');
    enter(p);
    p.push(
      stateMessage(groups, {
        thread: threadView({ status: 'busy', exchanges: [said('earlier')] })
      })
    );
    const doc = p.window.document;
    assert.ok(doc.querySelector('#thread > .turn.sending'));
    assert.equal(doc.querySelector('#thread .outbox'), null);
  });

  it('flies on to the turn that takes over from the echo', (t) => {
    const p = openPanel(t);
    open(p);
    const flights = motion(p);
    importComposer(p, 'look at the parser');
    enter(p);
    const doc = p.window.document;
    assert.ok(doc.querySelector('.flier'), 'no flight to interrupt');
    p.push(
      stateMessage(groups, {
        thread: threadView({
          status: 'busy',
          exchanges: [said('earlier'), said('look at the parser')]
        })
      })
    );
    const words = [...doc.querySelectorAll<HTMLElement>('#thread > .turn.user')]
      .at(-1)
      ?.querySelector<HTMLElement>('.body p');
    const fliers = [...doc.querySelectorAll('.flier')];
    assert.equal(fliers.length, 1, 'the flight was cut short');
    const fades = on(flights, fliers[0]).filter(({ frames }) => frames[0]?.opacity !== undefined);
    assert.deepEqual(
      fades.map(({ frames }) => frames.at(-1)?.opacity),
      [0.5, 1],
      'the copy landed dimmed on a turn at full strength'
    );
    assert.equal(words?.style.visibility, 'hidden', 'two copies of the words on screen');
    on(flights, fliers[0]).forEach((flight) => flight.finish());
    assert.equal(words?.style.visibility, '');
    assert.equal(doc.querySelector('.aloft'), null);
  });

  it('lands the copy at once when nothing takes over from the echo', (t) => {
    const p = openPanel(t);
    open(p);
    motion(p);
    importComposer(p, '/simplify');
    enter(p);
    const doc = p.window.document;
    assert.ok(doc.querySelector('.flier'), 'no flight to interrupt');
    p.push(
      stateMessage(groups, {
        thread: threadView({
          exchanges: [said('earlier'), { mark: 'skill', skill: 'simplify', by: 'you' }]
        })
      })
    );
    assert.equal(doc.querySelector('.aloft'), null, 'a copy flew on with nowhere to land');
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
