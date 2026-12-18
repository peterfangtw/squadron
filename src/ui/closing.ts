/**
 * What an End click means, before anything is signalled or confirmed — and
 * which cards say so while it is happening.
 *
 * "Close" survives throughout in the identifiers and on the wire — `closePlan`,
 * `closeDescendants`, `{ type: 'close' }` — where it is the name of a message,
 * not of the act. The act is ending, and the prose says so.
 *
 * Decisions only: dismiss vs confirm vs end-without-ask, who would cascade,
 * the modal copy, and which descendants an End includes. The host runs
 * the plan against a confirm port and the kill routes (`endHeld` /
 * SIGTERM) — those stay untested host-side on purpose; route is thin and the
 * broker will shrink it further.
 */

import { sessionFamilies } from '../core/session_families';
import { Session } from '../core/model';
import { endDetail } from './text';
import { buildLineage, displayName } from './views';

/** Gathered by the host before the plan is asked for. */
export type CloseInputs = {
  /**
   * This window's owned registry already has an exit for this pid — the End
   * button is a dismiss, not a kill. Host measures via `dropSession`'s predicate
   * (or equivalent) without side effects until it executes.
   */
  alreadyDead: boolean;
  /** Transcript has at least one exchange the dock would show. */
  hasExchanges: boolean;
  /**
   * How many processes `snapshotTree` named for the dialog detail — copy only,
   * so absent when the host has not scanned. It scans only for a plan that says
   * `countsProcesses`, then asks again; both end routes rescan before signalling.
   */
  processCount?: number;
};

/**
 * Pure answer to "what should this End click do?".
 *
 * - `noop` — pid not on the board
 * - `dismiss` — already-dead owned session; drop the card only
 * - `confirm` — show a modal; `cascadeFor[buttonLabel]` is who else to end
 *   (missing choice / cancel → do nothing)
 * - `stop` — no modal; end with the given cascade (usually empty). The kind
 *   keeps the old word; see the note above
 */
export type ClosePlan =
  | { kind: 'noop' }
  | { kind: 'dismiss' }
  | {
      kind: 'confirm';
      message: string;
      detail: string;
      buttons: string[];
      /** Button label → cascade list. Undefined choice means cancel. */
      cascadeFor: Record<string, Session[]>;
      /** The detail counts processes, so `processCount` changes the copy. */
      countsProcesses?: true;
    }
  | { kind: 'stop'; cascade: Session[] };

export function selectionEnded(
  pid: number | undefined,
  startedAt: number | undefined,
  ended: readonly Pick<Session, 'pid' | 'startedAt'>[]
): boolean {
  return (
    pid !== undefined &&
    ended.some((session) => session.pid === pid && session.startedAt === startedAt)
  );
}

/**
 * CLI and Remote authority follows spawn edges and origin stamps only.
 * Include idle descendants. Seed the walk with the caller's target already
 * seen so a cycle cannot include the target in its own descent.
 */
export function closeDescendants(pid: number, sessions: readonly Session[]): Session[] {
  const lineage = buildLineage([...sessions]);
  const seen = new Set<number>([pid]);
  const found: Session[] = [];
  const queue = [...(lineage.get(pid)?.children ?? [])];
  // The stamp is the half the walk cannot reach: it names the session a fan-out
  // was opened at, so a descent whose middle has already gone still says who is
  // responsible for it. Asked of every session this walk reaches and never of a
  // session above it — a stamp names an ancestor, so matching one anywhere else
  // would offer to end a card's own siblings. Both directions feed the same
  // queue, which is what closes a chain that alternates between them:
  // `cli/spawn.ts` opens a fan-out at an explicit `--parent-session-id`, so a stamp is not
  // always the root and one union pass is not always enough.
  //
  // Two live sessions can share a conversation ID after resume. A stamp
  // names the conversation, so both incarnations can reach its descent.
  const idOf = new Map(sessions.map((s) => [s.pid, s.sessionId]));
  const stampedOn = (id: string | undefined): number[] =>
    id === undefined || id === ''
      ? []
      : sessions.filter((s) => s.originSessionId === id).map((s) => s.pid);
  queue.push(...stampedOn(idOf.get(pid)));
  while (queue.length > 0) {
    const next = queue.shift();
    if (next === undefined || seen.has(next)) {
      continue;
    }
    seen.add(next);
    // Walked through but not offered: its end is already sent, and its own
    // children may not have been.
    found.push(...sessions.filter((s) => s.pid === next && !s.closing));
    queue.push(...(lineage.get(next)?.children ?? []), ...stampedOn(idOf.get(next)));
  }
  return found;
}

// A session's name can run to a paragraph; the title stays one line and the
// body, which wraps, carries the name.
const END_TITLE = 'End this session?';

export function closePlan(
  session: Session | undefined,
  sessions: readonly Session[],
  inputs: CloseInputs
): ClosePlan {
  if (!session) {
    return { kind: 'noop' };
  }
  if (inputs.alreadyDead) {
    return { kind: 'dismiss' };
  }

  const peers = sessionFamilies(sessions).peers(session);
  if (peers.length) return familyPlan(session, peers);

  if (session.status !== 'idle' || inputs.hasExchanges) {
    return {
      kind: 'confirm',
      message: END_TITLE,
      detail: `${leadLine(session)}\n\n${endDetail(inputs.processCount ?? 0)}`,
      buttons: ['End session'],
      cascadeFor: { 'End session': [] },
      countsProcesses: true
    };
  }

  return { kind: 'stop', cascade: [] };
}

/**
 * The body's first line: the name, and its state when busy or waiting, in the
 * cascade rows' `name — state` form. `waitingFor` is a noun phrase — ours or
 * the CLI's free text — so no sentence fits every value.
 */
function leadLine(session: Session): string {
  const label = displayName(session);
  const named = session.waitingFor ?? (session.status === 'unknown' ? undefined : session.status);
  return named === undefined || session.status === 'idle' ? label : `${label} — ${named}`;
}

function familyPlan(session: Session, peers: Session[]): ClosePlan {
  const all = `End all ${peers.length + 1}`;
  const priority = { busy: 0, waiting: 1, unknown: 2, idle: 3 };
  const targets = [session, ...peers].sort((a, b) => priority[a.status] - priority[b.status]);
  const rows = targets.map((s) => `${displayName(s)} — ${s.waitingFor ?? s.status} · ${s.cwd}`);
  const warning = targets.some((s) => s.status === 'busy')
    ? ' Ending a busy session interrupts its work.'
    : '';
  return {
    kind: 'confirm',
    message: END_TITLE,
    detail: `End ${displayName(session)} alone or end these family members across all folders in this window?${warning}\n\n${rows.join('\n')}`,
    buttons: [all, 'End just this one'],
    cascadeFor: { [all]: peers, 'End just this one': [] }
  };
}
