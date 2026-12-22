import * as assert from 'node:assert/strict';
import { it } from 'node:test';
import * as harness from '../harness';

it('places Default model against the webview even when the drawer has more room below', (t) => {
  const p = harness.openPanel(t);
  p.push(harness.stateMessage([harness.groupView()]));
  const drawer = harness.openAgents(p);
  const row = harness.switchRow(drawer, 'Default model');
  const body = drawer.querySelector<HTMLElement>('#bottomdrawer-body');
  const menu = row.parentElement?.querySelector<HTMLElement>('.fmenu');
  assert.ok(body && menu);
  Object.defineProperties(p.window.document.documentElement, {
    clientWidth: { value: 900 },
    clientHeight: { value: 800 }
  });
  const Rect = p.window.DOMRect as typeof DOMRect;
  body.getBoundingClientRect = () => new Rect(200, 450, 600, 350);
  row.getBoundingClientRect = () => new Rect(210, 480, 160, 50);
  Object.defineProperties(menu, {
    offsetWidth: { value: 240 },
    offsetHeight: { value: 300 }
  });

  row.click();
  assert.equal(menu.hidden, false);
  assert.equal(menu.style.top, '175px');
  assert.equal(menu.style.left, '130px');
  assert.equal(menu.style.maxHeight, '');
});
