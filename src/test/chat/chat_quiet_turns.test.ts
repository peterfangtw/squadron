/**
 * Prompts no reader typed — a peer's message and a wait's result — drawn as one
 * line under their label until opened. jsdom proves the state, the names and
 * what is reachable; that one line is what paints is smoke's and the eye's.
 */

import * as assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { cardView, groupView, openPanel, stateMessage, threadView, type Panel } from '../harness';
import { settledTurn } from './chat_helpers';

const SENDER = '01a10571-4b2e-7c11-9d3a-5f0c2b7e8a14';
const TEXT = 'Tests pass.\n\nTwo files changed.';

type Peers = Parameters<typeof cardView>[0][];

function open(t: TestContext, thread: ThreadView, peers: Peers = []) {
  const p = openPanel(t);
  const push = (next: ThreadView, cards: Peers = peers): void => {
    const sessions = [cardView({ pid: 101 }), ...cards.map((card) => cardView(card))];
    p.push(stateMessage([groupView({ sessions })], { thread: next }));
  };
  push(thread);
  p.window.document.querySelector<HTMLElement>('.card[data-pid="101"]')?.click();
  push(thread);
  return { p, push };
}

const all = (p: Panel, sel: string): HTMLElement[] => [
  ...p.window.document.querySelectorAll<HTMLElement>(`#thread ${sel}`)
];

function only(p: Panel, sel = '.turn.quiet'): HTMLElement {
  const [turn, extra] = all(p, sel);
  assert.ok(turn, `no ${sel}`);
  assert.equal(extra, undefined, `more than one ${sel}`);
  return turn;
}

function part(turn: HTMLElement, sel: string): HTMLElement {
  const node = turn.querySelector<HTMLElement>(sel);
  assert.ok(node, `no ${sel}`);
  return node;
}

const toggle = (turn: HTMLElement): HTMLElement => part(turn, '.who button[aria-expanded]');

function assertOpen(turn: HTMLElement, expected: boolean): void {
  assert.equal(toggle(turn).getAttribute('aria-expanded'), String(expected));
  assert.equal(part(turn, '.body').hasAttribute('inert'), !expected);
}

const peerTurn = (at?: number): ExchangeView => ({
  ...settledTurn(TEXT, SENDER),
  ...(at === undefined ? {} : { at })
});
const waitTurn: ExchangeView = {
  role: 'wait',
  text: 'All 1 finished.',
  blocks: [{ html: '<p>All 1 finished.<br>Fix login: reported.</p>' }]
};
const heldPeer = { id: 'q1', text: TEXT, from: SENDER };
const heldWait = { id: 'q2', text: 'All 1 finished.', role: 'wait' as const };

describe('a turn no reader typed', () => {
  const rows: [string, ThreadView][] = [
    ['a settled peer message', threadView({ exchanges: [peerTurn(1)] })],
    ['a settled wait', threadView({ exchanges: [waitTurn] })],
    ['a peer message being sent', threadView({ status: 'busy', sending: [heldPeer] })],
    ['a wait being sent', threadView({ status: 'busy', sending: [heldWait] })],
    ['a held peer message', threadView({ status: 'busy', queued: [heldPeer] })],
    ['a held wait', threadView({ status: 'busy', queued: [heldWait] })]
  ];
  for (const [name, thread] of rows) {
    it(`draws ${name} shut, and its label opens and shuts it`, (t) => {
      const { p } = open(t, thread);
      const turn = only(p);
      assertOpen(turn, false);
      toggle(turn).click();
      assertOpen(turn, true);
      toggle(turn).click();
      assertOpen(turn, false);
    });
  }

  it('opens from the line itself, and then leaves the text to be read', (t) => {
    const { p } = open(t, threadView({ exchanges: [peerTurn(1)] }));
    const turn = only(p);
    // An inert body is no hit target: the browser gives its press to the turn.
    turn.click();
    assertOpen(turn, true);
    part(turn, '.body').click();
    assertOpen(turn, true);
  });

  it('leaves the reader’s own turns whole', (t) => {
    const { p } = open(
      t,
      threadView({
        status: 'busy',
        exchanges: [settledTurn('mine')],
        queued: [{ id: 'q1', text: 'also mine' }]
      })
    );
    assert.equal(all(p, '.turn.quiet').length, 0);
    assert.equal(all(p, '[inert]').length, 0);
  });

  it('stays open when the turn is drawn again', (t) => {
    const { p, push } = open(t, threadView({ exchanges: [peerTurn(1)] }));
    const before = only(p);
    toggle(before).click();
    // A turn ahead of it moves every key after it, so this one is rebuilt.
    push(threadView({ exchanges: [settledTurn('mine'), peerTurn(1)] }));
    const after = only(p);
    assert.notEqual(after, before);
    assertOpen(after, true);
  });

  it('opens one of two messages delivered together, not both', (t) => {
    const other = { ...settledTurn('And one more thing.', SENDER), at: 1 };
    const { p, push } = open(t, threadView({ exchanges: [peerTurn(1), other] }));
    const [first] = all(p, '.turn.quiet');
    assert.ok(first);
    toggle(first).click();
    push(threadView({ exchanges: [settledTurn('mine'), peerTurn(1), other] }));
    const [one, two] = all(p, '.turn.quiet');
    assert.ok(one && two);
    assertOpen(one, true);
    assertOpen(two, false);
  });

  it('dismisses a held row without opening it', (t) => {
    const { p } = open(t, threadView({ status: 'busy', queued: [heldPeer] }));
    const turn = only(p);
    const dismiss = part(turn, '.qact');
    assert.equal(toggle(turn).contains(dismiss), false);
    dismiss.click();
    assertOpen(turn, false);
    assert.equal(p.posted.filter((m) => m.type === 'dismissQueued').length, 1);
  });
});

describe('a held message landing in the thread', () => {
  const landed = (t: TestContext, held: QueuedView, turn: ExchangeView): Element[] => {
    const { p, push } = open(t, threadView({ status: 'busy', queued: [held] }));
    const moved: Element[] = [];
    const proto = p.window.Element.prototype as unknown as {
      animate: () => Partial<Animation>;
      getBoundingClientRect: () => DOMRect;
    };
    proto.animate = function (this: Element) {
      moved.push(this);
      return {};
    };
    // The outbox stands below the thread's turns, so a landing has a way to go.
    proto.getBoundingClientRect = function (this: Element) {
      return { left: 0, top: this.closest('.outbox') ? 300 : 0, width: 9, height: 9 } as DOMRect;
    };
    push(threadView({ status: 'busy', exchanges: [turn] }));
    return moved.filter((node) => node.closest('.turn'));
  };

  it('flies the reader’s own words, and not a peer’s, whose one line would clip them', (t) => {
    assert.ok(landed(t, { id: 'q1', text: TEXT }, settledTurn(TEXT)).length > 0);
    assert.deepEqual(landed(t, heldPeer, peerTurn(1)), []);
  });
});

describe('the sender of a peer message', () => {
  const thread = threadView({ exchanges: [peerTurn(1), settledTurn('mine')] });
  const sender = (p: Panel): HTMLElement => part(only(p), '.who [data-sender]');

  it('is named by its card', (t) => {
    const { p } = open(t, thread, [{ pid: 7, name: 'Fix login', sessionId: SENDER }]);
    assert.equal(sender(p).textContent, 'Fix login');
    assert.equal(sender(p).classList.contains('gone'), false);
    assert.equal(toggle(only(p)).getAttribute('aria-label'), 'peer Fix login');
  });

  it('is named by its id when this board has no card for it', (t) => {
    const { p } = open(t, thread, [{ pid: 7, name: 'Not named yet' }]);
    assert.equal(sender(p).textContent, 'session 2b7e8a14');
    assert.equal(sender(p).classList.contains('gone'), true);
    assert.match(sender(p).dataset.tip ?? '', /^No card on this board/);
    assert.ok(sender(p).dataset.tip?.includes(SENDER));
  });

  it('follows a rename and an ending without redrawing the thread', (t) => {
    const { p, push } = open(t, thread, [{ pid: 7, name: 'Fix login', sessionId: SENDER }]);
    const drawn = all(p, '.turn');
    push(thread, [{ pid: 7, name: 'Fix logout', sessionId: SENDER }]);
    assert.equal(sender(p).textContent, 'Fix logout');
    push(thread, []);
    assert.equal(sender(p).textContent, 'session 2b7e8a14');
    assert.deepEqual(all(p, '.turn'), drawn);
  });

  it('is the live card when a closing one holds the same id', (t) => {
    const { p } = open(t, thread, [
      { pid: 7, name: 'Before resume', sessionId: SENDER, closing: true },
      { pid: 8, name: 'After resume', sessionId: SENDER }
    ]);
    assert.equal(sender(p).textContent, 'After resume');
  });
});
