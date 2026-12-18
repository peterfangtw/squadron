import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import { endPlan } from '../../cli/end_plan';
import { listPlan } from '../../cli/list';
import { lapses } from '../../core/bridge/lifetime';
import { confirmedFamily, familyForMove, familyForStart } from '../../core/session_families';
import { session } from '../views_helpers';

function member(pid: number, parentSessionId?: string) {
  return session({
    pid,
    startedAt: pid,
    sessionId: 's' + pid,
    familyId: 'project',
    source: 'owned',
    windowId: 'w',
    parentSessionId,
    brand: 'claude',
    cache: { ttlMs: 3600000, source: 'measured', at: 1000 }
  });
}

it('limits CLI listing, CLI End and Remote cleanup to real spawn edges', () => {
  const root = member(1),
    child = member(2, 's1'),
    joined = member(3);
  const board = [root, child, joined];
  const mine = listPlan({ mine: '' }, board, 's1');
  assert.deepEqual(mine.ok && mine.rows.map((row) => row.pid), [2]);
  const denied = endPlan({ pid: 3 }, board, 's1');
  assert.equal(!denied.ok && denied.about, 'descent');
  const cascade = endPlan({ pid: 1, any: '' }, board, 's3');
  assert.deepEqual(cascade.ok && cascade.members.map((s) => s.pid), [1, 2]);
  const [lapse] = lapses(
    [
      {
        schema: 1,
        id: 'test',
        messenger: 'fake',
        anchor: 'A',
        refs: ['A'],
        latest: 'A',
        owner: 'U1',
        state: 'live',
        root: {
          pid: 1,
          startedAt: 1,
          sessionId: 's1',
          brand: 'claude',
          cwd: root.cwd,
          label: 'root',
          remoteSpawned: true
        },
        past: [],
        notices: [],
        createdAt: 1,
        updatedAt: 1
      }
    ],
    board.map((s) => ({ session: s, pending: [], label: s.sessionId })),
    []
  );
  assert.deepEqual(
    lapse?.members.map((m) => m.pid),
    [2]
  );
});

it('rechecks the offered set after confirmation and aborts on a lost initiator', () => {
  const clicked = member(1),
    peer = member(2),
    other = member(3);
  const offered = [peer, other];
  assert.deepEqual(confirmedFamily(clicked, offered, [clicked, peer, member(4)]), [peer]);
  for (const change of [
    { startedAt: 10 },
    { familyId: 'new' },
    { closing: true as const },
    { endStuck: true as const }
  ]) {
    assert.deepEqual(confirmedFamily(clicked, offered, [clicked, { ...peer, ...change }, other]), [
      other
    ]);
    assert.equal(
      confirmedFamily(clicked, offered, [{ ...clicked, ...change }, peer, other]),
      undefined
    );
  }
});

it('moves one member, preserving spawn edges and changing only future inheritance', () => {
  const parent = member(1);
  const child = member(2, 's1');
  const other = { ...member(3), familyId: 'other' };
  const owned = [parent, child, other];
  const fresh = () => 'fresh';
  const original = { ...parent, familyId: 'project' };
  const moved = familyForMove(original, other, owned, fresh);
  assert.equal(moved, 'other');
  parent.familyId = moved;
  assert.equal(child.familyId, 'project');
  assert.equal(child.parentSessionId, parent.sessionId);
  assert.equal(familyForStart('new', undefined, parent.sessionId, owned), 'other');
  assert.equal(familyForMove(original, null, owned, fresh), undefined);
  assert.equal(confirmedFamily(original, [child], owned), undefined);
  const left = familyForMove({ ...parent, familyId: 'other' }, null, owned, fresh);
  assert.equal(left, 'fresh');
  parent.familyId = left;
  assert.equal(familyForStart('new', undefined, parent.sessionId, owned), 'fresh');
  assert.equal(other.familyId, 'other');
});

it('requires two current eligible incarnations to join and an explicit leave to split', () => {
  const one = { ...member(1), familyId: 'a' };
  const two = { ...member(2), familyId: 'b' };
  const fresh = () => 'fresh';
  for (const change of [
    { startedAt: 42 },
    { familyId: 'moved' },
    { background: true as const },
    { closing: true as const },
    { endStuck: true as const }
  ]) {
    assert.equal(familyForMove(one, two, [{ ...one, ...change }, two], fresh), undefined);
    assert.equal(familyForMove(one, two, [one, { ...two, ...change }], fresh), undefined);
  }
  assert.equal(familyForMove(one, two, [one], fresh), undefined);
  assert.equal(familyForMove(one, two, [two], fresh), undefined);
  assert.equal(familyForMove(one, one, [one, two], fresh), undefined);
  assert.equal(familyForMove(one, null, [one, two], fresh), undefined);
});
