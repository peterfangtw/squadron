import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cardView, groupView, openPanel, stateMessage, workflowView } from '../harness';

const groups = [groupView({ sessions: [cardView({ pid: 5, owned: true, startedAt: 5_000 })] })];
const ship = workflowView({ id: 'ship', label: 'PR & CI' });

describe('Workflows', () => {
  it('keeps the drawer open when the last workflow disappears', (t) => {
    const p = openPanel(t);
    const doc = p.window.document;
    p.push(stateMessage(groups, { workflows: [ship] }));
    const button = doc.querySelector<HTMLElement>('#bottomhub .wmore');
    button?.click();
    const drawer = doc.getElementById('bottomdrawer');
    assert.equal(drawer?.hidden, false);
    p.push(stateMessage(groups, { workflows: [] }));
    assert.equal(drawer?.hidden, false);
    assert.equal(doc.querySelector('#bottomhub .wmore'), button);
    assert.equal(drawer?.querySelector('.wsrow'), null);
    assert.ok(drawer?.querySelector('.wsnew'));
    assert.equal(doc.getElementById('bottomdrawer-foot')?.hidden, true);
  });
});
