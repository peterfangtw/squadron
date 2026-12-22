/**
 * A message landing in the thread: the held row's words travel from where the
 * outbox drew them to the user turn that replaced it, in one paint.
 *
 * Generic over the source: `measure` reads whichever rows the caller's selector
 * names, and `land` pairs the ones that left with user turns that were not in
 * the thread before. The outbox is its caller; a composer send flies a copy
 * instead (`lift`/`alight`), and both settle through `brighten`.
 *
 * FLIP by the text, not the turn: the turn's rail fades in where it stands and
 * only the words move, so a row and its turn that sit at the same place move
 * nothing at all. WAAPI only — no class the morph could carry over — and only
 * where `animate` exists and something moved, so jsdom paints and returns.
 */

/** A source row, read before the paint that may remove it. */
type Source = { id?: string; words: string; left: number; top: number };

export type Measured = {
  selector: string;
  rows: Source[];
  /** The bar the rows sat over, kept for its fade in place. */
  bar?: { node: HTMLElement; left: number; top: number; width: number };
  /** Every user turn already drawn, so a turn kept by the morph is not "new". */
  before: Set<Element>;
};

/** The travel every send in the dock shares, the first one's included. */
export const MOVE_MS = 320;
export const EASE = 'cubic-bezier(.2,.7,.2,1)';
const STAGGER_MS = 40;
const BAR_MS = 120;
const REDUCED_MS = 150;

/** Read the source rows' places before the paint. None, nothing read. `bar`
 *  names a strip under them that fades in place once they have all gone. */
export function measure(host: HTMLElement, selector: string, bar?: string): Measured | undefined {
  const rows = [...host.querySelectorAll<HTMLElement>(selector)];
  if (!rows.length || !canAnimate(host)) return undefined;
  const strip = bar ? host.querySelector<HTMLElement>(bar) : null;
  const barBox = strip?.getBoundingClientRect();
  return {
    selector,
    rows: rows.map((row) => {
      const box = textOf(row).getBoundingClientRect();
      return { id: row.dataset.outboxId, words: wordsOf(row), left: box.left, top: box.top };
    }),
    bar:
      strip && barBox
        ? { node: strip, left: barBox.left, top: barBox.top, width: barBox.width }
        : undefined,
    before: new Set(host.querySelectorAll('.turn.user'))
  };
}

/** After the paint and the scroll that follows it: move each row that left to
 *  the turn that took its place. */
export function land(host: HTMLElement, measured: Measured | undefined): void {
  if (!measured) return;
  const stayed = new Set(
    [...host.querySelectorAll<HTMLElement>(measured.selector)].map((row) => row.dataset.outboxId)
  );
  const gone = measured.rows.filter((row) => row.id === undefined || !stayed.has(row.id));
  if (!gone.length) return;
  const fresh = [...host.querySelectorAll<HTMLElement>('.turn.user')].filter(
    (turn) => !measured.before.has(turn) && !turn.matches(measured.selector)
  );
  const pairs = pair(gone, fresh);
  if (!pairs.length) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    for (const [, turn] of pairs) {
      turn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
    }
    return;
  }
  // Every read before any write: one layout for the batch.
  const moves = pairs.map(([source, turn]) => {
    const text = textOf(turn);
    const box = text.getBoundingClientRect();
    return { turn, text, dx: source.left - box.left, dy: source.top - box.top };
  });
  if (!moves.some(({ dx, dy }) => dx || dy)) return;
  for (const [i, { turn, text, dx, dy }] of moves.entries()) {
    const timing: KeyframeAnimationOptions = {
      duration: MOVE_MS,
      delay: i * STAGGER_MS,
      easing: EASE,
      fill: 'backwards'
    };
    const shift = `translate(${dx}px, ${dy}px)`;
    text.animate([{ transform: shift }, { transform: 'none' }], timing);
    const body = turn.querySelector<HTMLElement>('.body');
    if (body) {
      const rail = getComputedStyle(body).borderLeftColor;
      body.animate(
        [
          { borderLeftColor: 'transparent', opacity: 0.75 },
          { borderLeftColor: rail, opacity: 1 }
        ],
        timing
      );
    }
    crossfadeTag(turn, shift, timing);
  }
  // Only once every source has left: a bar still standing is still in use.
  if (!stayed.size) fadeBar(host, measured.bar);
}

/** What a send leaves from, read before the box clears: the first block of
 *  what was typed, the box's height, its placeholder, and where the thread's
 *  turns stood. */
export type Lifted = {
  box: DOMRect;
  writing?: { node: HTMLElement; height: number };
  ghost?: HTMLElement;
  standing: Map<Element, number>;
};

/** The thread turns that can slide: the last ones, which are all a pinned
 *  reader sees. Bounds the reads on a long thread. */
const STANDING = 40;
const GHOST_DELAY_MS = 140;
const GHOST_MS = 120;
const DOTS_MS = 200;

/** Read the box and the thread before the box clears. Only the first block
 *  flies: an image-only send or a long one flies its opening line. */
export function lift(input: HTMLElement, thread: HTMLElement): Lifted | undefined {
  const block = input.querySelector('.ProseMirror > :first-child');
  if (!block || typeof block.animate !== 'function') return undefined;
  const writing = input.closest<HTMLElement>('.compose-writing');
  return {
    box: block.getBoundingClientRect(),
    writing: writing
      ? { node: writing, height: writing.getBoundingClientRect().height }
      : undefined,
    ghost: input.parentElement?.querySelector<HTMLElement>('.hintghost') ?? undefined,
    standing: new Map(
      [...thread.children].slice(-STANDING).map((node) => [node, node.getBoundingClientRect().top])
    )
  };
}

/**
 * Fly what was typed from the box to the turn drawn for it. A copy flies over
 * the dock rather than the turn's own words: `#thread` scrolls and would clip
 * the travel over the composer, and the morph may rebuild the turn mid-flight
 * once the send's answer rewrites what it delivered. The turn's words stay
 * hidden until the copy is on them, so the reader sees one copy at a time.
 * Around it, on the same curve: the box closes behind the words, the turns
 * already in the thread slide up to make room, and the dots wait for the
 * landing. Reduced motion is the turn's crossfade and nothing else.
 */
export function alight(lifted: Lifted | undefined, turn: HTMLElement | undefined): void {
  if (!lifted) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) closeBox(lifted);
  if (!turn || !inView(turn)) return;
  if (reduced) {
    turn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
    return;
  }
  const text = textOf(turn);
  const body = turn.querySelector<HTMLElement>('.body');
  const to = text.getBoundingClientRect();
  const dx = lifted.box.left - to.left;
  const dy = lifted.box.top - to.top;
  if (!dx && !dy) return;
  makeRoom(lifted, turn);
  const look = getComputedStyle(text);
  const settled = body ? getComputedStyle(body).opacity : '1';
  const copy = text.cloneNode(true) as HTMLElement;
  copy.classList.add('aloft', 'flier');
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    font: look.font,
    color: look.color,
    lineHeight: look.lineHeight,
    letterSpacing: look.letterSpacing,
    whiteSpace: look.whiteSpace
  });
  document.body.append(copy);
  text.style.visibility = 'hidden';
  const timing: KeyframeAnimationOptions = { duration: MOVE_MS, easing: EASE };
  const flight = copy.animate(
    [
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 1 },
      { transform: 'none', opacity: Number(settled) || 1 }
    ],
    { ...timing, fill: 'forwards' }
  );
  if (body) railIn(body, timing);
  // The label comes in over the flight's second half, as the words arrive.
  turn
    .querySelector<HTMLElement>('.who')
    ?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], timing);
  dotsAfter(turn);
  const entry = { text, flight };
  flights.add(entry);
  const done = (): void => {
    flights.delete(entry);
    copy.remove();
    text.style.visibility = '';
  };
  flight.onfinish = done;
  flight.oncancel = done;
}

/** The box shrinks from the typed height to its empty one instead of
 *  snapping, and its placeholder waits for the words to clear it. */
function closeBox({ writing, ghost }: Lifted): void {
  if (writing) {
    const now = writing.node.getBoundingClientRect().height;
    if (Math.abs(now - writing.height) > 0.5) {
      writing.node.animate(
        [
          { height: `${writing.height}px`, overflow: 'hidden' },
          { height: `${now}px`, overflow: 'hidden' }
        ],
        { duration: MOVE_MS, easing: EASE }
      );
    }
  }
  if (ghost && getComputedStyle(ghost).display !== 'none') {
    ghost.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: GHOST_MS,
      delay: GHOST_DELAY_MS,
      easing: 'linear',
      fill: 'backwards'
    });
  }
}

/**
 * The turns already in the thread slide up from where they stood, rather than
 * jumping when the echo appends. Only by as much as the send added: a reader
 * the send took back from far up the thread moves further than that, and a
 * slide over that distance would be the scroll, animated.
 */
function makeRoom({ standing }: Lifted, turn: HTMLElement): void {
  const thread = turn.parentElement;
  if (!thread) return;
  const added = [...thread.children]
    .filter((node) => !standing.has(node))
    .reduce((sum, node) => sum + node.getBoundingClientRect().height, 0);
  const moves: [Element, number][] = [];
  for (const [node, top] of standing) {
    if (!node.isConnected || node.parentElement !== thread) continue;
    const dy = top - node.getBoundingClientRect().top;
    if (Math.abs(dy) > 0.5 && Math.abs(dy) <= added + 0.5) moves.push([node, dy]);
  }
  for (const [node, dy] of moves) {
    node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
      duration: MOVE_MS,
      easing: EASE
    });
  }
}

/** The dots the send raised come in once the words have landed. */
function dotsAfter(turn: HTMLElement): void {
  let next = turn.nextElementSibling;
  while (next && !next.querySelector(':scope > .working')) next = next.nextElementSibling;
  next?.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: DOTS_MS,
    delay: MOVE_MS,
    easing: 'linear',
    fill: 'backwards'
  });
}

/** Turns still drawn as on their way, read before a paint. */
export type Pending = { rows: Pick<Source, 'words'>[]; before: Set<Element> };

const PENDING = '.turn.user.sending:not(.queued)';

/** Read the echoes and in-flight rows before the paint that may retire them. */
export function pending(host: HTMLElement): Pending | undefined {
  const rows = [...host.querySelectorAll<HTMLElement>(PENDING)];
  if (!rows.length || !canAnimate(host)) return undefined;
  return {
    rows: rows.map((row) => ({ words: wordsOf(row) })),
    before: new Set(host.querySelectorAll('.turn.user'))
  };
}

/**
 * The settle: a turn the transcript drew in place of one still on its way
 * brightens from the dimmed body to full, instead of the keyed rebuild popping
 * it. The same 150 ms fade under reduced motion — it moves nothing.
 */
export function brighten(host: HTMLElement, measured: Pending | undefined): void {
  if (!measured) return;
  const fresh = [
    ...host.querySelectorAll<HTMLElement>('.turn.user:not(.sending):not(.queued)')
  ].filter((turn) => !measured.before.has(turn));
  for (const [, turn] of pair(measured.rows, fresh)) {
    turn
      .querySelector<HTMLElement>('.body')
      ?.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
  }
}

/** Copies in the air, by the words they are standing in for. */
const flights = new Set<{ text: HTMLElement; flight: Animation }>();

/**
 * After a paint: a copy whose words left the document lands now. The morph
 * rebuilt its turn (the send's answer rewrote the echo, or the transcript's
 * turn took over), and the new node shows its words, so a copy still flying
 * would be the second one on screen.
 */
export function settle(): void {
  for (const { text, flight } of [...flights]) if (!text.isConnected) flight.cancel();
}

/** Every copy down at once, for a thread being replaced by another. */
export function ground(): void {
  for (const { flight } of [...flights]) flight.cancel();
}

/** Whether the turn stands where the reader can see it land. Full history keeps
 *  the reader at the top while the echo draws at the bottom. */
function inView(turn: HTMLElement): boolean {
  const frame = turn.closest('#thread')?.getBoundingClientRect();
  if (!frame) return false;
  const at = turn.getBoundingClientRect();
  return at.bottom >= frame.top && at.top <= frame.bottom;
}

/** The turn's own rail, faded in where it stands. */
function railIn(body: HTMLElement, timing: KeyframeAnimationOptions): void {
  const rail = getComputedStyle(body).borderLeftColor;
  body.animate([{ borderLeftColor: 'transparent' }, { borderLeftColor: rail }], timing);
}

/**
 * Each source's turn: the one carrying its outbox id (a row the host still
 * draws as sending), else the next new turn with its words, in order — one
 * delivery of three held messages is three turns, oldest first.
 */
function pair<S extends { id?: string; words: string }>(
  gone: S[],
  fresh: HTMLElement[]
): [S, HTMLElement][] {
  const taken = new Set<HTMLElement>();
  const pairs: [S, HTMLElement][] = [];
  let after = 0;
  for (const source of gone) {
    let turn = source.id
      ? fresh.find((node) => !taken.has(node) && node.dataset.outboxId === source.id)
      : undefined;
    if (!turn) {
      const at = fresh.findIndex(
        (node, i) => i >= after && !taken.has(node) && said(wordsOf(node), source.words)
      );
      if (at >= 0) {
        turn = fresh[at];
        after = at + 1;
      }
    }
    if (!turn) continue;
    taken.add(turn);
    pairs.push([source, turn]);
  }
  return pairs;
}

/** The same message: its words, or its words with an attachment line after. */
const said = (turn: string, row: string): boolean =>
  !!row && (turn === row || turn.startsWith(row + '\n') || turn.startsWith(row + ' '));

/** "sending" over the turn's own "you", fading out as the label fades in. */
function crossfadeTag(turn: HTMLElement, shift: string, timing: KeyframeAnimationOptions): void {
  const who = turn.querySelector<HTMLElement>('.who');
  if (!who) return;
  const tag = document.createElement('span');
  tag.className = 'flytag';
  tag.textContent = 'sending';
  turn.classList.add('landing');
  turn.append(tag);
  who.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  const out = tag.animate(
    [
      { transform: shift, opacity: 1 },
      { transform: 'none', opacity: 0 }
    ],
    { ...timing, fill: 'both' }
  );
  const done = (): void => {
    tag.remove();
    turn.classList.remove('landing');
  };
  out.onfinish = done;
  out.oncancel = done;
}

/**
 * The bar the rows sat over, left where it was and faded, rather than gone in a
 * frame while the rows are still on their way. A copy in `#thread`'s parent: a
 * child of `#thread` itself would shift every index `ui.threadKeys` pairs.
 */
function fadeBar(host: HTMLElement, bar: Measured['bar']): void {
  const frame = host.parentElement;
  if (!bar || !frame || bar.node.isConnected) return;
  const origin = frame.getBoundingClientRect();
  const ghost = bar.node.cloneNode(true) as HTMLElement;
  ghost.classList.add('qghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.left = `${bar.left - origin.left}px`;
  ghost.style.top = `${bar.top - origin.top}px`;
  ghost.style.width = `${bar.width}px`;
  frame.append(ghost);
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: BAR_MS,
    easing: 'ease-out',
    fill: 'forwards'
  });
  fade.onfinish = () => ghost.remove();
  fade.oncancel = () => ghost.remove();
}

const canAnimate = (host: HTMLElement): boolean => typeof host.animate === 'function';

/** What moves: the body's first child, which is the words, or the body itself. */
function textOf(turn: HTMLElement): HTMLElement {
  const body = turn.querySelector<HTMLElement>('.body');
  return (body?.firstElementChild as HTMLElement | null) ?? body ?? turn;
}

/** The words, without what a held row adds after them (an image count, a
 *  workflow's label): the same node `textOf` moves. */
const wordsOf = (turn: HTMLElement): string => (textOf(turn).textContent ?? '').trim();
