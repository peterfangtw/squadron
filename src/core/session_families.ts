import type { Session } from './model';

type Source = Pick<Session, 'pid' | 'startedAt'>;
type Candidate = Source &
  Pick<Session, 'sessionId' | 'familyId' | 'background' | 'closing' | 'endStuck'>;

export function canJoinFamily(s: Candidate): boolean {
  return !!s.familyId && !s.background && !s.closing && !s.endStuck;
}

export function familyForStart(
  fresh: string,
  source: Source | undefined,
  parent: string | undefined,
  owned: Iterable<Candidate>
): string | undefined {
  if (!source && !parent) return fresh;
  let match: Candidate | undefined;
  for (const s of owned) {
    if (!canJoinFamily(s)) continue;
    if (source ? s.pid !== source.pid || s.startedAt !== source.startedAt : s.sessionId !== parent)
      continue;
    if (match) return source ? undefined : fresh;
    match = s;
  }
  return match?.familyId ?? (source ? undefined : fresh);
}

function matchesMember(s: Candidate, expected: FamilyMember): boolean {
  return (
    !!expected &&
    canJoinFamily(s) &&
    s.pid === expected.pid &&
    s.startedAt === expected.startedAt &&
    s.familyId === expected.familyId
  );
}

/** Only an explicit null leaves. A missing or stale selection cannot split a family. */
export function familyForMove(
  member: FamilyMember,
  source: FamilyMember | null,
  owned: Iterable<Candidate>,
  fresh: () => string
): string | undefined {
  let current = false;
  let destination: string | undefined;
  let hasPeer = false;
  for (const s of owned) {
    if (matchesMember(s, member)) current = true;
    else if (source === null) {
      if (canJoinFamily(s) && s.familyId === member?.familyId) hasPeer = true;
    } else if (matchesMember(s, source)) destination = s.familyId;
  }
  if (!current) return undefined;
  if (source === null) return hasPeer ? fresh() : undefined;
  return destination === member.familyId ? undefined : destination;
}

export interface SessionFamilies {
  boxes(group: string): FamilyView[] | undefined;
  peers(clicked: Session): Session[];
}

export function sessionFamilies(
  sessions: readonly Session[],
  groupOf?: (s: Session) => string
): SessionFamilies {
  const byKey = new Map<string, Session[]>();
  const groups = new Map<string, Map<string, FamilyView>>();
  const seen = new Set<string>();
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt || a.pid - b.pid)) {
    const identity = s.pid + '/' + s.startedAt;
    if (!s.familyId || s.background || seen.has(identity)) continue;
    seen.add(identity);

    const members = byKey.get(s.familyId) ?? [];
    members.push(s);
    byKey.set(s.familyId, members);
  }
  if (groupOf)
    for (const [key, members] of byKey) {
      const head = members[0];
      if (!head || members.length < 2) continue;
      for (const s of members) {
        const group = groupOf(s);
        const local = groups.get(group) ?? new Map<string, FamilyView>();
        const box = local.get(key) ?? {
          head: head.pid,
          total: members.length,
          members: [] as number[]
        };
        box.members.push(s.pid);
        local.set(key, box);
        groups.set(group, local);
      }
    }
  return {
    boxes(group) {
      const local = groups.get(group);
      return local ? [...local.values()] : undefined;
    },
    peers(clicked) {
      if (!clicked.familyId || !canJoinFamily(clicked)) return [];
      const members = byKey.get(clicked.familyId) ?? [];
      const current = members.find(
        (s) => s.pid === clicked.pid && s.startedAt === clicked.startedAt
      );
      return current && canJoinFamily(current)
        ? members.filter((s) => s !== current && canJoinFamily(s))
        : [];
    }
  };
}

/** Undefined aborts the click. An empty list still ends the clicked session. */
export function confirmedFamily(
  clicked: Session,
  offered: readonly Session[],
  owned: Iterable<Candidate>
): Session[] | undefined {
  const live = new Map<number, number>();
  for (const s of owned)
    if (canJoinFamily(s) && s.familyId === clicked.familyId) live.set(s.pid, s.startedAt);
  if (live.get(clicked.pid) !== clicked.startedAt) return undefined;
  return offered.filter((s) => s.familyId === clicked.familyId && live.get(s.pid) === s.startedAt);
}
