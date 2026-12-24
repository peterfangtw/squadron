/**
 * A message moving through the dock: from the box to the row drawn for it, and
 * from the outbox to the turn that replaced its row.
 *
 * What moves is the message, whichever node stands for it. All of its words
 * travel as one, in a copy that `launch` flies and `settle` keeps on its row
 * when a paint rebuilds that row. A send leaves from the box (`lift`/`alight`),
 * a held message from its outbox row (`measure`/`land`). What was already in
 * the thread makes room on the same curve (`stand`/`slide`).
 *
 * FLIP by the text, not the turn: the turn's rail fades in where it stands and
 * only the words move, so a row and its turn that sit at the same place move
 * nothing at all. WAAPI only — no class the morph could carry over — and only
 * where `animate` exists and something moved, so jsdom paints and returns.
 */

/** A source row, read before the paint that may remove it. */
type Source = { id?: string; words: string; left: number; top: number; strength: number };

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
      const box = anchorOf(row).getBoundingClientRect();
      const body = row.querySelector<HTMLElement>('.body');
      const strength = body ? strengthOf(body) : 1;
      return { id: nameOf(row), words: wordsOf(row), left: box.left, top: box.top, strength };
    }),
    bar:
      strip && barBox
        ? { node: strip, left: barBox.left, top: barBox.top, width: barBox.width }
        : undefined,
    before: new Set(host.querySelectorAll('.turn.user'))
  };
}

/** After the paint and the scroll that follows it: move each row that left to
 *  the turn that took its place. Answers whether any moved, and so whether the
 *  thread has room to make. */
export function land(host: HTMLElement, measured: Measured | undefined): boolean {
  if (!measured) return false;
  const stayed = new Set([...host.querySelectorAll<HTMLElement>(measured.selector)].map(nameOf));
  const gone = measured.rows.filter((row) => row.id === undefined || !stayed.has(row.id));
  if (!gone.length) return false;
  // A peer's turn is held to one line, which would clip its words on the way.
  const fresh = [...host.querySelectorAll<HTMLElement>('.turn.user:not(.peer)')].filter(
    (turn) => !measured.before.has(turn) && !turn.matches(measured.selector) && !awaited(turn)
  );
  const pairs = pair(gone, fresh);
  if (!pairs.length) return false;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    for (const [, turn] of pairs) {
      turn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
    }
    return false;
  }
  const moves = pairs.filter(([source, turn]) => {
    const to = placeOf(turn);
    return source.left !== to.left || source.top !== to.top;
  });
  if (!moves.length) return true;
  // One start for the batch: rows leaving one after another would stretch and
  // close the gaps between them.
  const timing: KeyframeAnimationOptions = { duration: MOVE_MS, easing: EASE };
  for (const [source, turn] of moves) {
    const to = placeOf(turn);
    launch(turn, source, source.strength, MOVE_MS);
    const body = turn.querySelector<HTMLElement>('.body');
    if (body) railIn(body, timing);
    crossfadeTag(turn, `translate(${source.left - to.left}px, ${source.top - to.top}px)`, timing);
  }
  // Only once every source has left: a bar still standing is still in use.
  if (!stayed.size) fadeBar(host, measured.bar);
  return true;
}

/** What a send leaves from, read before the box clears: where its first line
 *  stood, the box's height, its placeholder, and where the thread stood. */
export type Lifted = {
  left: number;
  top: number;
  writing?: { node: HTMLElement; height: number };
  ghost?: HTMLElement;
  /** Absent for a reader the send brings back to the end: a slide over that
   *  distance would be the scroll, animated. */
  standing?: Standing;
};

const GHOST_DELAY_MS = 140;
const GHOST_MS = 120;
const DOTS_MS = 200;

/** Read the box and the thread before the box clears. A message scrolled
 *  inside its box leaves from the box's top edge. */
export function lift(
  input: HTMLElement,
  thread: HTMLElement,
  following: boolean
): Lifted | undefined {
  const block = input.querySelector('.ProseMirror > :first-child');
  if (!block || typeof block.animate !== 'function') return undefined;
  const writing = input.closest<HTMLElement>('.compose-writing');
  const box = block.getBoundingClientRect();
  return {
    left: box.left,
    top: Math.max(box.top, input.getBoundingClientRect().top),
    writing: writing
      ? { node: writing, height: writing.getBoundingClientRect().height }
      : undefined,
    ghost: input.parentElement?.querySelector<HTMLElement>('.hintghost') ?? undefined,
    ...(following ? { standing: stand(thread) } : {})
  };
}

/**
 * Fly what was typed from the box to the row drawn for it, in the thread or in
 * the outbox. A copy flies over the dock rather than the row's own words:
 * `#thread` scrolls and would clip the travel over the composer. The row's
 * words stay hidden until the copy is on them, so the reader sees one copy at a
 * time. Around it, on the same curve: the box closes behind the words, the
 * thread makes room, and the dots wait for the landing. Reduced motion is the
 * row's crossfade and nothing else.
 */
export function alight(
  lifted: Lifted | undefined,
  thread: HTMLElement,
  turn: HTMLElement | undefined
): void {
  if (!lifted) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) closeBox(lifted, thread);
  if (!turn || !inView(turn)) return;
  if (reduced) {
    turn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
    return;
  }
  const to = placeOf(turn);
  if (lifted.left === to.left && lifted.top === to.top) return;
  if (lifted.standing) slide(thread, lifted.standing);
  launch(turn, lifted, 1, MOVE_MS);
  const timing: KeyframeAnimationOptions = { duration: MOVE_MS, easing: EASE };
  const body = turn.querySelector<HTMLElement>('.body');
  if (body) railIn(body, timing);
  // The label comes in over the flight's second half, as the words arrive.
  turn
    .querySelector<HTMLElement>('.who')
    ?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], timing);
  dotsAfter(turn);
}

type Place = { left: number; top: number };

/** A message in the air: its copy, and the row it is standing in for. */
type Flight = {
  /** The send's own id, which outlives a rewrite of its words. */
  operationId?: string;
  words: string;
  turn: HTMLElement;
  /** The other turns drawn when it left, which are other messages: by node,
   *  and by name for the rows a paint rebuilds. */
  others: Set<Element | string>;
  to: Place;
  /** The clipping frame, and the copy inside it. */
  sky: HTMLElement;
  copy: HTMLElement;
  travel: Animation;
  /** When it is due, on `performance.now`, whatever redirects it. */
  due: number;
  /** Given `REDIRECT_MS` past its time once, and not again. */
  late?: true;
};

const flights = new Set<Flight>();

/** The least a redirected flight takes, so a late one glides, not jumps. */
const REDIRECT_MS = 160;

/** Where a turn's words come to rest, any slide under way left out. */
const placeOf = (turn: HTMLElement): Place => {
  const { left, top } = anchorOf(turn).getBoundingClientRect();
  return { left, top: top - driftOf(turn) };
};

const driftOf = (turn: HTMLElement): number =>
  shiftOf(slides.get(turn) ?? slides.get(nameOf(turn) ?? turn), turn);

/** Send a copy of the turn's words from `from` to where the turn has them. */
function launch(
  turn: HTMLElement,
  from: Place,
  opacity: number,
  duration: number,
  late?: true
): void {
  const body = turn.querySelector<HTMLElement>('.body');
  const thread = turn.closest('#thread');
  if (!body || !thread) return;
  const to = placeOf(turn);
  const box = body.getBoundingClientRect();
  const look = getComputedStyle(body);
  // From the thread's top edge down: a message taller than the view must not
  // cross the dock's head.
  const ceiling = thread.getBoundingClientRect().top;
  const sky = document.createElement('div');
  sky.className = 'aloft sky';
  sky.style.top = `${ceiling}px`;
  sky.setAttribute('aria-hidden', 'true');
  // The turn's own classes, so the copy lays out by the rules its row does.
  const copy = document.createElement('div');
  copy.className = turn.className;
  copy.classList.remove('sending');
  copy.classList.add('flier');
  Object.assign(copy.style, {
    left: `${box.left}px`,
    top: `${box.top - driftOf(turn) - ceiling}px`,
    width: `${box.width}px`,
    font: look.font,
    color: look.color,
    letterSpacing: look.letterSpacing
  });
  const words = body.cloneNode(true) as HTMLElement;
  Object.assign(words.style, { opacity: '1', borderLeftColor: 'transparent' });
  for (const part of words.children) (part as HTMLElement).style.visibility = '';
  copy.append(words);
  sky.append(copy);
  document.body.append(sky);
  hide(turn, true);
  const travel = copy.animate(
    [
      { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` },
      { transform: 'none' }
    ],
    { duration, easing: EASE, fill: 'forwards' }
  );
  fade(copy, opacity, turn, duration);
  const flight: Flight = {
    operationId: turn.dataset.operationId,
    words: wordsOf(turn),
    turn,
    others: new Set(
      [...thread.querySelectorAll<HTMLElement>('.turn.user')]
        .filter((other) => other !== turn)
        .flatMap((other) => [other, nameOf(other) ?? other])
    ),
    to,
    sky,
    copy,
    travel,
    due: performance.now() + duration,
    ...(late ? { late } : {})
  };
  flights.add(flight);
  travel.onfinish = () => end(flight);
  travel.oncancel = () => end(flight);
}

/** Put a flight down and show its words. Done here rather than left to the
 *  cancel's own event, which comes a frame later: by then the row may be hidden
 *  again under the next copy. */
function end(flight: Flight): void {
  if (!flights.delete(flight)) return;
  flight.sky.remove();
  hide(flight.turn, false);
  flight.travel.cancel();
}

/** The copy arrives as strong as the row it lands on. */
function fade(copy: HTMLElement, from: number, turn: HTMLElement, duration: number): void {
  const body = turn.querySelector<HTMLElement>('.body');
  copy.animate([{ opacity: from }, { opacity: body ? strengthOf(body) : 1 }], {
    duration,
    easing: EASE,
    fill: 'forwards'
  });
}

const strengthOf = (node: HTMLElement): number => Number(getComputedStyle(node).opacity) || 1;

function hide(turn: HTMLElement, hidden: boolean): void {
  for (const part of partsOf(turn)) part.style.visibility = hidden ? 'hidden' : '';
}

/** Whether a copy is on its way to this turn. */
const awaited = (turn: HTMLElement): boolean => [...flights].some((flight) => flight.turn === turn);

/**
 * After a paint: keep every copy on its message. The host taking a send, the
 * send's answer rewriting its words and the transcript's turn each rebuild the
 * row under the copy. One that stands where the last did is a change of node
 * and nothing the reader sees; one that stands elsewhere is flown to from where
 * the copy is. A message with no row left lands at once.
 */
export function settle(host: HTMLElement): void {
  for (const flight of [...flights]) {
    const turn = flight.turn.isConnected ? flight.turn : successor(host, flight);
    if (!turn || !inView(turn)) {
      end(flight);
      continue;
    }
    const to = placeOf(turn);
    const left = Math.max(flight.due - performance.now(), 0);
    if (Math.abs(to.left - flight.to.left) < 0.5 && Math.abs(to.top - flight.to.top) < 0.5) {
      if (flight.turn !== turn) {
        flight.turn = turn;
        // The send's answer may have rewritten them.
        flight.words = wordsOf(turn);
        hide(turn, true);
        fade(flight.copy, strengthOf(flight.copy), turn, left);
      }
      continue;
    }
    if (!left && flight.late) {
      end(flight);
      continue;
    }
    const from = placeOf(flight.copy);
    const opacity = strengthOf(flight.copy);
    end(flight);
    // Time to glide there, once: a reply streaming in moves the row at every
    // paint, and each would put the landing off.
    const late = flight.late ?? (left < REDIRECT_MS ? true : undefined);
    launch(turn, from, opacity, flight.late ? left : Math.max(left, REDIRECT_MS), late);
  }
}

/** The row now drawn for a message in flight: its own echo rebuilt, else the
 *  first new one with its words that is no other send's echo. */
function successor(
  host: HTMLElement,
  { operationId, words, others }: Flight
): HTMLElement | undefined {
  const turns = [...host.querySelectorAll<HTMLElement>('.turn.user')].filter(
    (turn) => !others.has(turn) && !others.has(nameOf(turn) ?? turn) && !awaited(turn)
  );
  return (
    turns.find((turn) => operationId !== undefined && turn.dataset.operationId === operationId) ??
    turns.find((turn) => !turn.dataset.operationId && said(wordsOf(turn), words))
  );
}

/** Every copy down at once, for a thread being replaced by another. */
export function ground(): void {
  for (const flight of [...flights]) end(flight);
  for (const { motion } of slides.values()) motion.cancel();
  slides.clear();
}

/** Whether a paint now could cut a move short, so the thread is worth reading
 *  before it. */
export const moving = (): boolean => flights.size > 0;

/**
 * The box shrinks from the typed height to its empty one instead of snapping,
 * and its placeholder waits for the words to clear it. The thread has its final
 * size throughout, reaching under the closing box and clipped at its edge:
 * sized by the box, it would carry an outbox parked at its foot, and every
 * place read while the box closes would be a passing one.
 */
function closeBox({ writing, ghost }: Lifted, thread: HTMLElement): void {
  if (writing) {
    const now = writing.node.getBoundingClientRect().height;
    const shrink = writing.height - now;
    if (Math.abs(shrink) > 0.5) {
      const timing: KeyframeAnimationOptions = { duration: MOVE_MS, easing: EASE };
      writing.node.animate(
        [
          { height: `${writing.height}px`, overflow: 'hidden' },
          { height: `${now}px`, overflow: 'hidden' }
        ],
        timing
      );
      thread.parentElement?.animate(
        // Over the closing box, so it must not take the box's clicks.
        [
          { marginBottom: `${-shrink}px`, pointerEvents: 'none' },
          { marginBottom: '0px', pointerEvents: 'none' }
        ],
        timing
      );
      thread.animate(
        [{ clipPath: `inset(0 0 ${shrink}px 0)` }, { clipPath: 'inset(0 0 0px 0)' }],
        timing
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

/** Where what the reader can see stood, before a paint. By node, or by name
 *  for the outbox's parts, which every change to it rebuilds. */
export type Standing = Map<Element | string, number>;

/** The rows that can slide: the last ones, which are all a reader at the end
 *  sees. Bounds the reads on a long thread. */
const STANDING = 40;

type Slide = { node: HTMLElement; dy: number; rest: number; motion: Animation };

/** Rows making room now, by the same names. */
const slides = new Map<Element | string, Slide>();

function rowsOf(thread: HTMLElement): [Element | string, HTMLElement][] {
  const children = ([...thread.children] as HTMLElement[]).slice(-STANDING);
  return children.flatMap((node): [Element | string, HTMLElement][] =>
    node.matches('.outbox')
      ? ([...node.children] as HTMLElement[]).flatMap((part) => {
          const name = part.matches('.qbar') ? 'bar' : nameOf(part);
          return name === undefined ? [] : [[name, part]];
        })
      : [[node, node]]
  );
}

/** Where the rows stand, one that is still sliding where it is seen. */
export function stand(thread: HTMLElement): Standing {
  return new Map(rowsOf(thread).map(([name, node]) => [name, node.getBoundingClientRect().top]));
}

/** What a slide under way adds to where its node rests. */
function shiftOf(slide: Slide | undefined, node: HTMLElement): number {
  if (slide?.node !== node || slide.motion.playState === 'finished') return 0;
  return slide.dy * (1 - (slide.motion.effect?.getComputedTiming().progress ?? 1));
}

/**
 * After a paint: what was already there moves from where it stood to where it
 * stands, rather than jumping. A row already sliding to the same place carries
 * on, on its new node if the paint rebuilt it.
 */
export function slide(thread: HTMLElement, standing: Standing): void {
  // Every read before any write: one layout for the batch.
  const rows = rowsOf(thread).flatMap(([name, node]) => {
    const top = standing.get(name);
    const running = slides.get(name);
    const rest = node.getBoundingClientRect().top - shiftOf(running, node);
    return top === undefined ? [] : [{ name, node, running, rest, dy: top - rest }];
  });
  for (const { name, node, running, rest, dy } of rows) {
    const same = running !== undefined && Math.abs(running.rest - rest) < 0.5;
    if (same && running.node === node) continue;
    const from = same ? running.dy : dy;
    const at = same ? running.motion.currentTime : null;
    running?.motion.cancel();
    if (Math.abs(from) < 0.5) continue;
    const motion = node.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], {
      duration: MOVE_MS,
      easing: EASE
    });
    if (at !== null) motion.currentTime = at;
    const entry: Slide = { node, dy: from, rest, motion };
    slides.set(name, entry);
    const done = (): void => {
      if (slides.get(name) === entry) slides.delete(name);
    };
    motion.onfinish = done;
    motion.oncancel = done;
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

/** What a row is called across rebuilds: the host's id, or the send's own. */
const nameOf = (row: HTMLElement): string | undefined =>
  row.dataset.outboxId ?? row.dataset.operationId;

/** What moves: everything the body holds, or the body itself. */
function partsOf(turn: HTMLElement): HTMLElement[] {
  const body = turn.querySelector<HTMLElement>('.body');
  const parts = body ? ([...body.children] as HTMLElement[]) : [];
  return parts.length ? parts : [body ?? turn];
}

/** Where a message is, read off its first line. */
const anchorOf = (turn: HTMLElement): HTMLElement => partsOf(turn)[0] ?? turn;

/** The words, without what a held row adds after them (an image count, a
 *  workflow's label). */
const wordsOf = (turn: HTMLElement): string =>
  partsOf(turn)
    .filter((part) => !part.matches('.qshots, .workflow-chat-queued'))
    .map((part) => part.textContent ?? '')
    .join('\n')
    .trim();
