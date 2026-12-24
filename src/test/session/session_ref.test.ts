import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findRefs, refFor, refLabel, sessionName, shortId } from '../../core/session_ref';

describe('session refs', () => {
  it('finds what refFor wrote', () => {
    const path = '/Users/me/.claude/projects/-Users-me-proj/d6913539.jsonl';
    const text = `read ${refFor(6085, path)} first`;
    assert.deepEqual(findRefs(text), [
      { at: 5, text: refFor(6085, path), pid: 6085, transcript: path }
    ]);
  });

  it('finds every one, in order', () => {
    const text = `${refFor(1, '/a.jsonl')} and ${refFor(2, '/b.jsonl')}`;
    assert.deepEqual(
      findRefs(text).map((r) => r.pid),
      [1, 2]
    );
  });

  it('leaves a malformed one as prose', () => {
    assert.deepEqual(findRefs('@squadron[abc][/a.jsonl] @squadron[1][] @squadron[1]'), []);
  });

  it('names a session by its card, or by an id when it has none', () => {
    assert.equal(sessionName('Fix login', 7), 'Fix login');
    assert.equal(sessionName(undefined, '9c1e77ab'), 'session 9c1e77ab');
    assert.equal(refLabel(7, undefined), '@session 7');
  });

  it('shortens ids of sessions started together to different ones', () => {
    // UUIDv7, as Codex and Grok mint them: the head is the clock.
    const one = '01a10571-4b2e-7c11-9d3a-5f0c2b7e8a14';
    const two = '01a10571-4b2f-7a90-8b61-c4d19e3f6b02';
    assert.notEqual(shortId(one), shortId(two));
    assert.equal(shortId(one), '2b7e8a14');
  });
});
