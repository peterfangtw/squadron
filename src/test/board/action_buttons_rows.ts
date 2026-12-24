/**
 * The surfaces `action_buttons_rendered.test.ts` renders: one row per surface,
 * one state per arrangement its buttons can be in. Registers no test.
 *
 * `expect` maps a hook — the class or id naming *which* button it is — to the
 * classes its rank names (`ui/action_class.ts`).
 */

import * as assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import * as h from '../harness';
import * as tf from '../ticket_fixtures';

export type State = {
  name: string;
  render: (t: TestContext) => { p: h.Panel; root: Element };
  expect: Readonly<Record<string, string>>;
  /** Filled buttons the root may show at once; one unless the task names the exception. */
  fills?: number;
};

export type Row = {
  surface: string;
  /** Every hook of the surface the mapping table names; each must appear in some state. */
  hooks: readonly string[];
  states: readonly State[];
};

const FILL = 'action-fill';
const LINE = 'action-line';
const TEXT = 'action-text';
const DANGER = 'action-line action-danger';
const WARN = 'action-line action-warn';
const QUEUE = 'action-line action-queue';

/** One element, asserted present, so a broken fixture names itself. */
function $(p: h.Panel, selector: string, within?: Element): HTMLElement {
  const found = (within ?? p.window.document).querySelector<HTMLElement>(selector);
  assert.ok(found, `fixture: nothing matches ${selector}`);
  return found;
}

const signedOut = (): AccountView[] => [
  {
    brand: 'claude',
    name: 'Claude',
    mark: 'claude',
    state: 'signed_out',
    label: 'Not signed in',
    detail: 'Claude'
  },
  {
    brand: 'grok',
    name: 'Grok',
    mark: 'grok',
    state: 'signed_out',
    label: 'Not signed in',
    detail: 'Grok'
  },
  { brand: 'codex', name: 'Codex', mark: 'codex', state: 'coming_soon', detail: 'Coming soon' }
];

const signedIn = (): AccountView => ({
  brand: 'claude',
  name: 'Claude',
  mark: 'claude',
  state: 'signed_in',
  label: 'you@example.com',
  detail: 'Claude'
});

const missing = (brand: 'claude' | 'codex' | 'grok', name: string): AccountView => ({
  brand,
  name,
  mark: brand,
  state: 'not_installed',
  label: 'Not installed',
  detail: name
});

/* ---- composer and dialogs ---------------------------------------------- */

function draft(t: TestContext, text?: string): { p: h.Panel; root: Element } {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()]));
  h.newDraft(p);
  if (text !== undefined) h.typeIn(p, text);
  return { p, root: $(p, '#chat') };
}

/** An owned session blocked on `askRequest`, its dialog raised. */
function question(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const p = h.openThread(
    t,
    h.threadView({ owned: true, status: 'waiting', pending: [h.askRequest()] })
  );
  $(p, '#qlaunch').click();
  return { p, root: $(p, '#ask') };
}

const press = (p: h.Panel, key: string): void => {
  p.window.document.activeElement?.dispatchEvent(
    new p.window.KeyboardEvent('keydown', { key, bubbles: true })
  );
};

function permission(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const p = h.openThread(
    t,
    h.threadView({ pending: [h.permissionRequest({ always: 'Write(*)' })] })
  );
  p.window.document.querySelector<HTMLElement>('#qlaunch')?.click();
  return { p, root: $(p, '#ask') };
}

/** The same request pushed again after the press, as the host's next poll does. */
function repush(p: h.Panel, thread: ThreadView): void {
  p.push(h.stateMessage([h.groupView({ sessions: [h.cardView({ pid: 101 })] })], { thread }));
}

const composer: Row = {
  surface: 'composer',
  hooks: ['#send', '.login-cta button'],
  states: [
    {
      name: 'idle',
      render: (t) => draft(t, 'hello'),
      expect: { '#send': FILL }
    },
    {
      name: 'send disabled',
      render: (t) => draft(t),
      expect: { '#send': FILL }
    },
    {
      name: 'queuing',
      render: (t) => {
        const p = h.openThread(t, h.threadView({ status: 'busy' }));
        h.typeIn(p, 'next');
        return { p, root: $(p, '#chat') };
      },
      expect: { '#send': QUEUE }
    },
    {
      // The login CTA beside a disabled #send: the task's named two-fill case.
      name: 'signed-out login CTA',
      render: (t) => {
        const p = h.openThread(
          t,
          h.threadView({ pid: 5, owned: true, canSend: true, exchanges: [] }),
          { accounts: signedOut() }
        );
        return { p, root: $(p, '#chat') };
      },
      expect: { '#send': FILL, '.login-cta button': FILL },
      fills: 2
    }
  ]
};

const questionRow: Row = {
  surface: 'question',
  hooks: ['.cta', '.qcancel', '.qreply', '.qbail-back', '.qclose'],
  states: [
    {
      name: 'resting',
      render: question,
      expect: { '.cta': FILL, '.qcancel': TEXT }
    },
    {
      name: 'option chosen',
      render: (t) => {
        const { p, root } = question(t);
        for (const key of ['ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown', 'ArrowDown'])
          press(p, key);
        return { p, root };
      },
      expect: { '.cta.cur': FILL, '.qcancel': TEXT }
    },
    {
      // The reply box is where the bail-back is drawn.
      name: 'reply box',
      render: (t) => {
        const { p, root } = question(t);
        $(p, '.qbail-t', root).click();
        return { p, root };
      },
      expect: { '.qreply': LINE, '.qbail-back': TEXT, '.cta': FILL, '.qcancel': TEXT }
    },
    {
      name: 'answered',
      render: (t) => {
        const p = h.openThread(
          t,
          h.threadView({
            exchanges: [
              { role: 'assistant', text: '', blocks: [{ summary: 'Asked', ask: h.answeredAsk() }] }
            ]
          })
        );
        $(p, '#thread .tool .askpill').click();
        return { p, root: $(p, '#ask') };
      },
      expect: { '.qclose': LINE }
    },
    {
      name: 'sent and awaiting',
      render: (t) => {
        const { p, root } = question(t);
        $(p, '.qopt', root).click();
        $(p, '.cta', root).click();
        repush(p, h.threadView({ owned: true, status: 'waiting', pending: [h.askRequest()] }));
        return { p, root };
      },
      // The option rows are sent-and-away too, and come first.
      expect: { '.cta.away:disabled': FILL, '.qcancel': TEXT }
    }
  ]
};

const permissionRow: Row = {
  surface: 'permission',
  hooks: ['.pallow', '.palways', '.pdeny', '.pdeny-go'],
  states: [
    {
      name: 'resting',
      render: permission,
      expect: { '.pallow': FILL, '.palways': LINE, '.pdeny': LINE }
    },
    {
      name: 'deny reason open',
      render: (t) => {
        const { p, root } = permission(t);
        $(p, '.pdeny', root).click();
        return { p, root };
      },
      expect: {
        '.pallow': FILL,
        '.pdeny[aria-expanded="true"]': LINE,
        '.pdeny-go': LINE,
        '.qbail-back': TEXT
      }
    },
    {
      name: 'sent and awaiting',
      render: (t) => {
        const { p, root } = permission(t);
        $(p, '.pallow', root).click();
        repush(p, h.threadView({ pending: [h.permissionRequest({ always: 'Write(*)' })] }));
        return { p, root };
      },
      expect: { '.pallow.away': FILL, '.pdeny.away': LINE }
    }
  ]
};

/* ---- sheets ---------------------------------------------------------- */

function onBoard(t: TestContext): h.Panel {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()]));
  return p;
}

const confirmRow: Row = {
  surface: 'confirm modal',
  hooks: ['.confirm-go', '.confirm-cancel'],
  states: [
    {
      name: 'destructive',
      render: (t) => {
        const p = onBoard(t);
        return { p, root: h.openConfirm(p) };
      },
      expect: { '.confirm-go': DANGER, '.confirm-cancel': LINE }
    },
    {
      name: 'plain',
      render: (t) => {
        const p = onBoard(t);
        return {
          p,
          root: h.openConfirm(p, { title: 'Restart?', actions: [{ id: 'go', label: 'Restart' }] })
        };
      },
      expect: { '.confirm-go': FILL, '.confirm-cancel': LINE }
    }
  ]
};

const AUTH_URL = 'https://example.com/oauth/authorize?code=true';

function login(t: TestContext, pushes: Omit<LoginProgressMessage, 'type' | 'brand'>[]) {
  const p = h.openPanel(t);
  const root = h.openLogin(p, signedOut());
  for (const push of pushes) p.push({ type: 'loginProgress', brand: 'claude', ...push });
  return { p, root };
}

const BROWSER = {
  '.login-copy': LINE,
  '.login-cancel': LINE,
  '.login-browser': LINE,
  '.login-submit': FILL
};

/** The sign-out sheet, which draws into the same scrim. */
function signOut(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()], { accounts: [signedIn()] }));
  $(p, '#nav .lim').click();
  $(p, '#nav-actions .smenu.accts:not([hidden]) button.act.out').click();
  return { p, root: $(p, '#ascrim') };
}

const loginRow: Row = {
  surface: 'login sheet',
  hooks: [
    '.login-copy',
    '.login-code-copy',
    '.login-cancel',
    '.login-browser',
    '.login-submit',
    '.signout-go',
    '.signout-cancel',
    '.signout-close'
  ],
  states: [
    {
      name: 'starting',
      render: (t) => login(t, []),
      expect: { '.login-cancel': LINE }
    },
    {
      name: 'error before a url',
      render: (t) => login(t, [{ phase: 'error', message: 'claude not found' }]),
      expect: { '.login-cancel': LINE }
    },
    {
      name: 'browser',
      render: (t) => login(t, [{ phase: 'browser', url: AUTH_URL }]),
      expect: BROWSER
    },
    {
      name: 'paste',
      render: (t) => login(t, [{ phase: 'browser', url: AUTH_URL }, { phase: 'paste' }]),
      expect: BROWSER
    },
    {
      name: 'waiting',
      render: (t) => login(t, [{ phase: 'browser', url: AUTH_URL }, { phase: 'waiting' }]),
      expect: BROWSER
    },
    {
      name: 'error after a url',
      render: (t) =>
        login(t, [
          { phase: 'browser', url: AUTH_URL },
          { phase: 'error', message: 'Invalid code.' }
        ]),
      expect: BROWSER
    },
    {
      name: 'device code',
      render: (t) => login(t, [{ phase: 'waiting', url: AUTH_URL, userCode: 'ABCD-1234' }]),
      expect: {
        '.login-copy': LINE,
        '.login-code-copy': LINE,
        '.login-cancel': LINE,
        '.login-browser': LINE
      }
    },
    {
      name: 'sign-out confirm',
      render: signOut,
      expect: { '.signout-go': DANGER, '.signout-cancel': LINE }
    },
    {
      name: 'sign-out error',
      render: (t) => {
        const { p, root } = signOut(t);
        $(p, '.signout-go', root).click();
        p.push({
          type: 'signOutResult',
          brand: 'claude',
          phase: 'error',
          message: 'Logout timed out.'
        });
        return { p, root };
      },
      expect: { '.signout-close': LINE }
    }
  ]
};

/** The nav's accounts control; the menu it opens is out of scope (link-styled rows). */
function nav(t: TestContext, accounts: AccountView[]) {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()], { accounts }));
  return { p, root: $(p, '#nav') };
}

const navLoginRow: Row = {
  surface: 'nav login',
  hooks: ['button.lim.login'],
  states: [
    {
      name: 'signed out',
      render: (t) => nav(t, signedOut()),
      expect: { 'button.lim.login': FILL }
    },
    {
      name: 'signed out, accounts open',
      render: (t) => {
        const { p, root } = nav(t, signedOut());
        $(p, 'button.lim.login', root).click();
        $(p, '#nav-actions .smenu.accts:not([hidden])', root);
        return { p, root };
      },
      expect: { 'button.lim.login[aria-expanded="true"]': FILL }
    },
    {
      // Usage digits, not a ranked action: nothing on the nav is.
      name: 'signed in',
      render: (t) => nav(t, [signedIn()]),
      expect: {}
    }
  ]
};

const startupRow: Row = {
  surface: 'dock startup',
  hooks: ['[data-startup="status"]', '[data-startup="cancel"]'],
  states: [
    {
      name: 'Check status / Cancel',
      render: (t) => {
        const p = onBoard(t);
        h.sendDraft(p, 'a first turn');
        return { p, root: $(p, '#chat') };
      },
      expect: { '[data-startup="status"]': LINE, '[data-startup="cancel"]': LINE }
    }
  ]
};

/** Not in the plan's surface table, though the mapping table maps both. */
const historyRow: Row = {
  surface: 'dock history',
  hooks: ['.history-nav button', '#reply-prediction-back'],
  states: [
    {
      name: 'older messages hidden',
      render: (t) => {
        const p = h.openThread(t, h.threadView({ historyAvailable: true }));
        return { p, root: $(p, '#chat') };
      },
      expect: { '.history-nav button': LINE }
    },
    {
      name: 'last suggestion open',
      render: (t) => {
        const p = h.openThread(t, h.threadView(), {
          replySuggestionWorker: h.replySuggestionWorker
        });
        const detail = h.openReplySettings(h.openAgents(p));
        p.push({
          type: 'replyPrediction',
          prediction: {
            chatLabel: 'Other chat',
            request: 'request',
            requestTruncated: false,
            reply: 'reply',
            replyTruncated: false,
            options: []
          }
        });
        $(p, '[data-key="agents:reply-prediction"]', detail).click();
        return { p, root: $(p, '#reply-prediction') };
      },
      expect: { '#reply-prediction-back': LINE }
    }
  ]
};

const SERVERS_ROOT = '/Users/me/src/squadron';

/** The sheet over one start, `over` naming what runs there. */
function servers(t: TestContext, over: Partial<ServerRowView> = {}) {
  const p = h.openPanel(t);
  const root = h.openServers(
    p,
    [
      {
        branch: 'main',
        tree: SERVERS_ROOT,
        cwd: SERVERS_ROOT,
        runnerId: 'dev',
        label: 'npm run dev',
        ...over
      }
    ],
    SERVERS_ROOT
  );
  p.push(h.portsMsg({ cwd: SERVERS_ROOT, branch: 'main', runnerId: '' }));
  return { p, root };
}

const serversRow: Row = {
  surface: 'servers sheet',
  hooks: ['.sact', '.sact.chosen', '.sact[data-sheet="stop"]', '.sact[data-key^="wait:"]'],
  states: [
    {
      name: 'one row choosing',
      render: (t) => {
        const p = h.openPanel(t);
        const root = h.openServers(
          p,
          [
            {
              branch: 'main',
              tree: SERVERS_ROOT,
              cwd: SERVERS_ROOT,
              runnerId: 'dev',
              label: 'npm run dev'
            }
          ],
          SERVERS_ROOT
        );
        p.push(h.portsMsg({ cwd: SERVERS_ROOT, branch: 'main', runnerId: '' }));
        $(p, '#rbody .sstart .spick', root).click();
        return { p, root };
      },
      expect: { '.sact.chosen': FILL }
    },
    {
      name: 'resting',
      render: (t) => {
        const p = h.openPanel(t);
        const root = h.openServers(
          p,
          [
            {
              branch: 'main',
              tree: SERVERS_ROOT,
              cwd: SERVERS_ROOT,
              runnerId: 'dev',
              label: 'npm run dev'
            }
          ],
          SERVERS_ROOT
        );
        p.push(h.portsMsg({ cwd: SERVERS_ROOT, branch: 'main', runnerId: '' }));
        return { p, root };
      },
      expect: { '.sact': LINE }
    },
    {
      name: 'running',
      render: (t) => servers(t, { status: 'up', port: 3000, url: 'http://localhost:3000' }),
      expect: { '.sact[data-sheet="stop"]': LINE }
    },
    {
      name: 'starting',
      render: (t) => {
        const { p, root } = servers(t);
        $(p, '#rbody .sact[data-sheet="run"]', root).click();
        return { p, root };
      },
      expect: { '.sact[data-key^="wait:"]': LINE }
    }
  ]
};

/* ---- chat and tickets ------------------------------------------------ */

function tickets(t: TestContext, source: TicketSourceStatus, tickets?: TicketView[]) {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()], { ticketSource: source, ...(tickets && { tickets }) }));
  $(p, '#board-tickets').click();
  return { p, root: $(p, '#tk-list') };
}

const ticketsRow: Row = {
  surface: 'tickets',
  hooks: ['.tkconnect', '[data-key="access-warning"] .tkconnect', '.tkclear'],
  states: [
    {
      name: 'access warning',
      render: (t) => {
        const source = tf.ticketSourceView();
        return tickets(
          t,
          {
            ...source,
            options: {
              scopeId: 'team-a',
              viewerId: 'u_2',
              assignees: [],
              states: [],
              priorities: [],
              accessWarning: 'Some projects need the repo scope.'
            }
          },
          []
        );
      },
      expect: { '[data-key="access-warning"] .tkconnect': FILL }
    },
    {
      name: 'empty with connect',
      render: (t) =>
        tickets(
          t,
          tf.ticketSourceView({ failure: 'credentials', stale: true, error: 'Invalid API key' })
        ),
      expect: { '.tkconnect': FILL }
    },
    {
      name: 'connect disabled',
      render: (t) =>
        tickets(
          t,
          tf.ticketSourceView({ failure: 'service', stale: true, loading: true, error: 'Offline' })
        ),
      expect: { '.tkconnect:disabled': FILL }
    },
    {
      name: 'clear',
      render: (t) =>
        tickets(
          t,
          {
            ...tf.ticketSourceView(),
            linked: true,
            filter: { assignee: 'me', states: ['name:To Do'], priorities: ['1'] },
            options: {
              scopeId: 'team-a',
              viewerId: 'u_2',
              assignees: [{ id: 'anyone', label: 'Anyone' }],
              states: [tf.ticketState('To Do')],
              priorities: [{ ...tf.ticketPriority(1), label: 'Urgent' }]
            }
          },
          []
        ),
      expect: { '.tkclear': LINE }
    }
  ]
};

const detailsRow: Row = {
  surface: 'ticket details',
  hooks: ['.td-retry'],
  states: [
    {
      name: 'retry',
      render: (t) => {
        const row: TicketView = {
          scopeId: 'team-a',
          key: '["linear","issue-a"]',
          identifier: 'ENG-42',
          title: 'Read this ticket',
          url: 'https://example.test/ENG-42',
          priority: tf.ticketPriority(),
          state: tf.ticketState('Ready')
        };
        const p = h.openThread(t, h.threadView());
        p.push(
          h.stateMessage([h.groupView()], { ticketSource: tf.ticketSourceView(), tickets: [row] })
        );
        $(p, '#board-tickets').click();
        $(p, '.tkkey').click();
        const asked = p.posted.filter((m) => m.type === 'readTicket').at(-1);
        assert.ok(asked?.type === 'readTicket', 'fixture: the details sheet read nothing');
        p.push({
          type: 'ticketDetail',
          requestId: asked.requestId,
          state: 'error',
          reason: 'Service unavailable'
        });
        return { p, root: $(p, '#ticket-detail') };
      },
      expect: { '.td-retry': LINE }
    }
  ]
};

/* ---- the fbtn family ------------------------------------------------- */

const menuFooterRow: Row = {
  surface: 'menu footer',
  hooks: ['.ffoot .fclear', '.ffoot-act'],
  states: [
    {
      // The footer appears once a status is picked.
      name: 'tickets status menu',
      render: (t) => {
        const p = h.openPanel(t);
        p.push(
          h.stateMessage([
            h.groupView({
              sessions: [
                h.cardView({ pid: 1, name: 'b1', status: 'busy' }),
                h.cardView({ pid: 2, name: 'i1', status: 'idle' })
              ]
            })
          ])
        );
        const trigger = $(p, '#status-filter');
        trigger.click();
        const root = $(p, '#status-menu');
        [...root.querySelectorAll<HTMLElement>('.mitem')]
          .find((row) => /Busy/.test(row.textContent ?? ''))
          ?.click();
        if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
        return { p, root };
      },
      expect: { '.ffoot .fclear': LINE, '.ffoot-act': FILL }
    },
    {
      name: 'workflow menu',
      render: (t) => {
        const ship = h.workflowView({ id: 'ship', label: 'plan→build→review' });
        const p = h.openThread(t, h.threadView({ pid: 5 }), { workflows: [ship] });
        $(p, '#wattach .fpill').click();
        return { p, root: $(p, '#wattach .fmenu') };
      },
      expect: { '.ffoot-act': FILL }
    }
  ]
};

const timePickerRow: Row = {
  surface: 'time picker',
  hooks: ['.fbtn'],
  states: [
    {
      name: 'resting',
      render: (t) => {
        const p = h.openPanel(t);
        const scope = { repoKey: 'a'.repeat(64), launchCwd: '/Users/me/src/acme-web' };
        p.push({
          ...h.stateMessage([]),
          routines: {
            kind: 'ready',
            scope,
            repoRoot: scope.launchCwd,
            label: 'acme-web',
            revision: 1,
            rows: []
          }
        });
        $(p, '.routines-tab').click();
        $(p, '#bottomdrawer .wsnew').click();
        $(p, 'button[aria-label="Local time"]').click();
        return { p, root: $(p, '.time-picker-menu') };
      },
      expect: { '.fbtn': LINE }
    }
  ]
};

const idEntryRow: Row = {
  // The Default model flyout in Agents' settings, where "Enter an id…" is.
  surface: 'board settings id entry',
  hooks: ['.ffoot .fbtn'],
  states: [
    {
      name: 'resting',
      render: (t) => {
        const p = h.openPanel(t);
        p.push(h.stateMessage([h.groupView()], { models: [h.modelView()] }));
        h.switchRow(h.openAgents(p), 'Default model').click();
        return { p, root: $(p, '.fmenu.fly:not([hidden])') };
      },
      expect: { '.ffoot .fbtn': LINE }
    }
  ]
};

const threadRowsRow: Row = {
  surface: 'dock thread rows',
  hooks: [
    '[data-act="retry-held"]',
    '[data-act="dismiss-held"]',
    '.failed-restore',
    '.failed-dismiss'
  ],
  states: [
    {
      name: 'Retry / Dismiss',
      render: (t) => {
        const { p, root } = draft(t, 'begin');
        h.enter(p);
        const open = h.lastOpen(p);
        assert.ok(open.draftId, 'fixture: the draft posted no draftId');
        p.push({
          type: 'openResult',
          draftId: open.draftId,
          outcome: 'stopped',
          notice: 'Could not start'
        });
        return { p, root };
      },
      expect: { '[data-act="retry-held"]': LINE, '[data-act="dismiss-held"]': LINE }
    },
    {
      name: 'Restore / Dismiss',
      render: (t) => {
        const p = h.openThread(t, h.threadView({ startedAt: 1_000 }));
        h.typeIn(p, 'first');
        h.enter(p);
        const sent = p.posted.find((m) => m.type === 'send');
        assert.ok(sent?.type === 'send', 'fixture: nothing was sent');
        // A refusal into an empty box restores the text instead of drawing the row.
        h.typeIn(p, 'still writing');
        p.push({
          type: 'sendResult',
          pid: sent.pid,
          startedAt: sent.startedAt,
          operationId: sent.operationId,
          ok: false,
          reason: 'no'
        });
        return { p, root: $(p, '#chat') };
      },
      expect: { '.failed-restore': LINE, '.failed-dismiss': LINE }
    }
  ]
};

const OWNED_BOARD = (): GroupView[] => [
  h.groupView({ sessions: [h.cardView({ pid: 5, owned: true, startedAt: 5_000 })] })
];

const ROUTINE_ID = '11111111-1111-4111-8111-111111111111';

function routines(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const scope = { repoKey: 'a'.repeat(64), launchCwd: '/Users/me/src/acme-web' };
  const row: RoutineRowView = {
    id: ROUTINE_ID,
    definitionRevision: 1,
    name: 'Dependency review',
    enabled: true,
    schedule: { kind: 'daily', time: '09:00' },
    status: 'Due',
    occurrenceKey: 'epoch/day/2026-11-14',
    due: true
  };
  const p = h.openPanel(t);
  p.push({
    ...h.stateMessage([], { models: [h.modelView()] }),
    routines: {
      kind: 'ready',
      scope,
      repoRoot: scope.launchCwd,
      label: 'acme-web',
      revision: 1,
      rows: [row]
    }
  });
  $(p, '.routines-tab').click();
  const request = p.posted.find((m) => m.type === 'openRoutine');
  assert.ok(request?.type === 'openRoutine', 'fixture: the drawer opened no routine');
  p.push({
    type: 'routineLoaded',
    operationId: request.operationId,
    action: 'openRoutine',
    result: {
      kind: 'ok',
      id: ROUTINE_ID,
      definitionRevision: 1,
      draft: {
        name: row.name,
        enabled: true,
        schedule: row.schedule,
        task: {
          doc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Review dependencies' }] }
            ]
          },
          delivered: 'Review dependencies',
          targetChoice: { kind: 'default' },
          attachments: {},
          savedFromCwd: scope.launchCwd
        }
      }
    }
  });
  return { p, root: $(p, '#bottomdrawer') };
}

/** The routine renamed and saved, the host answering `ok` or `io`. */
function routineSaved(t: TestContext, ok: boolean): { p: h.Panel; root: HTMLElement } {
  const { p, root } = routines(t);
  $(p, '.routine-edit', root).click();
  const name = $(p, '.routine-name', root) as HTMLInputElement;
  name.value = 'Weekly review';
  name.dispatchEvent(new p.window.Event('input', { bubbles: true }));
  $(p, '.routine-edit', root).click();
  const save = p.posted.filter((m) => m.type === 'saveRoutine').at(-1);
  assert.ok(save?.type === 'saveRoutine', 'fixture: Save posted nothing');
  p.push({
    type: 'routineActionResult',
    operationId: save.operationId,
    action: 'saveRoutine',
    result: ok
      ? { kind: 'ok', id: ROUTINE_ID, definitionRevision: 2 }
      : { kind: 'io', reason: 'Disk unavailable' }
  });
  return { p, root };
}

function remote(t: TestContext, view?: RemoteStateView): { p: h.Panel; root: HTMLElement } {
  const board = [h.groupView({ sessions: [h.cardView({ pid: 1 })] })];
  const p = h.openPanel(t);
  p.push(h.stateMessage(board, { remote: h.remoteStateView() }));
  const root = h.openDrawer(p, 'remote');
  if (view) p.push(h.stateMessage(board, { remote: view }));
  return { p, root };
}

function mcpLogin(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const accounts: AccountView[] = [
    { ...signedIn(), detail: 'Claude · 1 session' },
    { brand: 'codex', name: 'Codex', mark: 'codex', state: 'coming_soon', detail: 'Coming soon' }
  ];
  const repo = '/Users/me/src/acme-web';
  const cell: McpBrandCell = {
    brand: 'claude',
    name: 'notion',
    label: 'Claude',
    mark: 'claude',
    state: 'busy',
    supported: true,
    canDisconnect: false,
    target: {
      brand: 'claude',
      name: 'notion',
      key: 'https://mcp.notion.com/mcp',
      declaration: { scope: 'project', root: repo },
      readCwd: repo
    },
    note: 'Open this to authorise, then come back',
    url: 'https://mcp.notion.com/authorize?code_challenge=abc'
  };
  const mcp: McpView = {
    hint: 'Each brand is its own login.',
    summary: 'Notion needs Claude',
    groups: [
      {
        root: repo,
        label: 'acme-web',
        path: '~/src/acme-web',
        here: true,
        servers: [
          {
            name: 'notion',
            key: 'https://mcp.notion.com/mcp',
            host: 'mcp.notion.com',
            projects: ['acme-web'],
            brands: [cell]
          }
        ]
      }
    ]
  };
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView({ sessions: [h.cardView()] })], { accounts, mcp }));
  const root = h.openAgents(p);
  $(p, '.mcpgo', root).click();
  return { p, root };
}

const REMOTE_RESTING = {
  '[data-key="remote:check"]': LINE,
  '[data-key="remote:guide"]': LINE,
  '.remote-field .fbtn': LINE,
  '[data-key="remote:forget:ask"]': LINE
};

const drawerRow: Row = {
  surface: 'drawer',
  hooks: [
    '.wsrow .del-yes',
    '.wsrow .del-no',
    '.routine-actions .ffoot-act',
    '.routine-edit',
    '.routine-delete .del-yes',
    '.routine-delete .del-no',
    '[data-key="remote:check"]',
    '[data-key="remote:guide"]',
    '.remote-field .fbtn',
    '[data-key="remote:forget:ask"]',
    '.rm-forget-yes',
    '[data-key="remote:forget:no"]',
    '[data-key="remote:warn:0:fix"]',
    '.aurl .mcp-open',
    '.aurl .mcp-copy'
  ],
  states: [
    {
      name: 'workflows row confirm',
      render: (t) => {
        const workflows = [
          h.workflowView({ id: 'ship', label: 'PR & CI' }),
          h.workflowView({ id: 'review', label: 'Peer Review', steps: [] })
        ];
        const p = h.openPanel(t);
        p.push(h.stateMessage(OWNED_BOARD(), { workflows }));
        $(p, '.card').click();
        p.push(
          h.stateMessage(OWNED_BOARD(), {
            workflows,
            thread: h.threadView({ pid: 5, startedAt: 5_000, owned: true })
          })
        );
        const root = h.openDrawer(p, 'workflows');
        $(p, '.wsrow .act.del', root).click();
        return { p, root };
      },
      expect: { '.wsrow .del-yes': WARN, '.wsrow .del-no': LINE }
    },
    {
      name: 'routines resting',
      render: routines,
      expect: { '.routine-actions .ffoot-act': FILL, '.routine-edit': LINE }
    },
    {
      name: 'routine saved',
      render: (t) => routineSaved(t, true),
      expect: { '.routine-edit[data-result="saved"]': LINE }
    },
    {
      name: 'routine save failed',
      render: (t) => routineSaved(t, false),
      expect: { '.routine-edit[data-result="failed"]': LINE }
    },
    {
      name: 'routines row confirm',
      render: (t) => {
        const { p, root } = routines(t);
        $(p, '.routine-row button[aria-label="Delete Dependency review"]', root).click();
        return { p, root };
      },
      expect: {
        '.routine-actions .ffoot-act': FILL,
        '.routine-edit': LINE,
        '.routine-delete .del-yes': WARN,
        '.routine-delete .del-no': LINE
      }
    },
    {
      // Warm has no ranked button; the row still holds its cascade and fill.
      name: 'warm',
      render: (t) => {
        const p = onBoard(t);
        return { p, root: h.openDrawer(p, 'warm') };
      },
      expect: {}
    },
    {
      name: 'awake',
      render: (t) => {
        const p = onBoard(t);
        return { p, root: h.openDrawer(p, 'awake') };
      },
      expect: {}
    },
    { name: 'remote resting', render: (t) => remote(t), expect: REMOTE_RESTING },
    {
      name: 'remote warning with its fix',
      render: (t) =>
        remote(
          t,
          h.remoteStateView({
            on: true,
            warnings: [{ text: 'Keep-awake is off', fix: 'keepAwake' }]
          })
        ),
      expect: { '[data-key="remote:warn:0:fix"]': LINE }
    },
    {
      name: 'remote check in flight',
      render: (t) =>
        remote(
          t,
          h.remoteStateView({
            check: { verdict: 'checking', text: 'Checking…', marks: ['todo', 'todo'], facts: [] }
          })
        ),
      expect: { '[data-key="remote:check"][aria-disabled="true"]': LINE }
    },
    {
      name: 'remote forget confirm',
      render: (t) => {
        const { p, root } = remote(t);
        $(p, '[data-key="remote:forget:ask"]', root).click();
        return { p, root };
      },
      expect: { '.rm-forget-yes': WARN, '[data-key="remote:forget:no"]': LINE }
    },
    {
      name: 'agents MCP login with a url',
      render: mcpLogin,
      expect: { '.aurl .mcp-open': FILL, '.aurl .mcp-copy': LINE }
    }
  ]
};

const guideRow: Row = {
  surface: 'Remote guide',
  hooks: ['.guide-copy', '.guide-create', '.guide-done'],
  states: [
    {
      name: 'resting',
      render: (t) => {
        const { p, root } = remote(t);
        $(p, '[data-key="remote:guide"]', root).click();
        const guide = $(p, '#gscrim');
        assert.ok(!guide.hidden, 'fixture: the guide did not open');
        return { p, root: guide };
      },
      expect: { '.guide-copy': LINE, '.guide-create': LINE, '.guide-done': FILL }
    }
  ]
};

/* ---- settings and onboarding ----------------------------------------- */

function settings(t: TestContext, page: string, accounts: AccountView[] = [signedIn()]) {
  const p = h.openPanel(t);
  p.push(h.stateMessage([h.groupView()], { accounts }));
  h.openSettings(p, page);
  // Every page stays in the document, so the root is the page itself.
  return { p, root: $(p, `#settings-${page.toLowerCase()}`) };
}

const settingsRow: Row = {
  surface: 'settings',
  hooks: [
    '.acct button.act.out',
    'button.act.in:not(.install)',
    'button.act.install',
    'button.act.path',
    '.settings-onboarding',
    '.report-survey',
    '.report-bugs',
    '.report-request'
  ],
  states: [
    {
      name: 'accounts signed in',
      render: (t) => settings(t, 'Accounts'),
      expect: { '.acct button.act.out': LINE }
    },
    {
      name: 'accounts signed out',
      render: (t) => settings(t, 'Accounts', signedOut()),
      expect: { 'button.act.in:not(.install)': FILL },
      // One Sign in per CLI not ready: the task's named Settings exception.
      fills: 2
    },
    {
      name: 'accounts not installed, path settable',
      render: (t) => settings(t, 'Accounts', [{ ...missing('codex', 'Codex'), canSetPath: true }]),
      expect: { 'button.act.install': FILL, 'button.act.path': LINE }
    },
    {
      // Soon is a span, not a button: nothing to rank.
      name: 'accounts soon',
      render: (t) =>
        settings(t, 'Accounts', [
          {
            brand: 'codex',
            name: 'Codex',
            mark: 'codex',
            state: 'coming_soon',
            detail: 'Coming soon'
          }
        ]),
      expect: {}
    },
    {
      name: 'report',
      render: (t) => settings(t, 'Report'),
      expect: { '.report-survey': LINE, '.report-bugs': LINE, '.report-request': LINE }
    },
    {
      name: 'about',
      render: (t) => settings(t, 'About'),
      expect: { '.settings-onboarding': LINE }
    },
    { name: 'general', render: (t) => settings(t, 'General'), expect: {} },
    { name: 'appearance', render: (t) => settings(t, 'Appearance'), expect: {} },
    { name: 'changelog', render: (t) => settings(t, 'Changelog'), expect: {} }
  ]
};

const claudeReady = (): AccountView[] => [
  signedIn(),
  {
    brand: 'codex',
    name: 'Codex',
    mark: 'codex',
    state: 'signed_out',
    label: 'Not signed in',
    detail: 'Codex'
  },
  missing('grok', 'Grok')
];

function onboardingAt(t: TestContext, steps: number) {
  const p = h.openPanel(t);
  h.openOnboarding(p, claudeReady());
  const root = $(p, '#onboarding');
  for (let i = 0; i < steps; i++) $(p, '#onboarding-continue, #onboarding-next', root).click();
  return { p, root };
}

const SLIDE = { '#onboarding-skip': TEXT, '#onboarding-back': LINE, '#onboarding-next': FILL };

const onboardingRow: Row = {
  surface: 'onboarding',
  hooks: [
    '#onboarding-recheck',
    '#onboarding-continue',
    '#onboarding-skip',
    '#onboarding-back',
    '#onboarding-next'
  ],
  states: [
    {
      name: 'Continue disabled',
      render: (t) => {
        const p = h.openPanel(t);
        h.openOnboarding(p, [
          missing('claude', 'Claude'),
          missing('codex', 'Codex'),
          missing('grok', 'Grok')
        ]);
        return { p, root: $(p, '#onboarding') };
      },
      expect: { '#onboarding-recheck': LINE, '#onboarding-continue': FILL }
    },
    {
      name: 'setup',
      render: (t) => onboardingAt(t, 0),
      expect: { '#onboarding-recheck': LINE, '#onboarding-continue': FILL }
    },
    { name: 'slide 1', render: (t) => onboardingAt(t, 1), expect: SLIDE },
    { name: 'slide 2', render: (t) => onboardingAt(t, 2), expect: SLIDE },
    {
      name: 'slide 3',
      render: (t) => onboardingAt(t, 3),
      expect: { '#onboarding-back': LINE, '#onboarding-next': FILL }
    }
  ]
};

/* ---- the workflow editor --------------------------------------------- */

function editShip(t: TestContext): { p: h.Panel; root: HTMLElement } {
  const p = h.openPanel(t);
  const ship = h.workflowView({ id: 'ship', label: 'plan→build→review' });
  p.push(
    h.stateMessage([h.groupView({ sessions: [h.cardView({ pid: 5, owned: true })] })], {
      workflows: [ship]
    })
  );
  h.openEditShip(p);
  return { p, root: $(p, '#wfeditor') };
}

/** Node 1 ("build"): node 0 cannot be removed, so it draws Done alone. */
const openNode = (root: Element): void => {
  const node = root.querySelectorAll<HTMLElement>('.wcnode')[1];
  assert.ok(node, 'fixture: the canvas drew no second node');
  node.click();
};

const HEAD = { '.weback': LINE, '.wedelete': DANGER, '.wesave': FILL };

const editorRow: Row = {
  surface: 'workflow editor',
  hooks: ['.weback', '.wedelete', '.wesave', '.weback.armed', '.wedelete.armed'],
  states: [
    { name: 'resting', render: editShip, expect: HEAD },
    {
      name: 'back armed',
      render: (t) => {
        const { p, root } = editShip(t);
        const name = root.querySelector<HTMLInputElement>('.wefield input');
        assert.ok(name, 'fixture: the editor drew no name field');
        name.value = 'shipping';
        name.dispatchEvent(new p.window.Event('input', { bubbles: true }));
        p.window.document.body.dispatchEvent(
          new p.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
        return { p, root };
      },
      expect: { '.weback.armed': DANGER, '.wedelete': DANGER, '.wesave': FILL }
    },
    {
      name: 'delete armed',
      render: (t) => {
        const { p, root } = editShip(t);
        $(p, '.wedelete', root).click();
        return { p, root };
      },
      expect: { '.weback': LINE, '.wedelete.armed': DANGER, '.wesave': FILL }
    },
    {
      // Save and the canvas's Done: the task's named two-fill exception.
      name: 'canvas node open',
      render: (t) => {
        const { p, root } = editShip(t);
        openNode(root);
        return { p, root };
      },
      expect: { ...HEAD, '.wcnode.editing .wcdone': FILL, '.wcnode.editing .werm': DANGER },
      fills: 2
    }
  ]
};

const canvasRow: Row = {
  surface: 'workflow canvas',
  hooks: ['.wcnode.editing .wcdone', '.wcnode.editing .werm'],
  states: [
    {
      name: 'node selected',
      render: (t) => {
        const { p } = editShip(t);
        const root = $(p, '#wfcanvas');
        openNode(root);
        return { p, root };
      },
      expect: { '.wcnode.editing .wcdone': FILL, '.wcnode.editing .werm': DANGER }
    }
  ]
};

export const ROWS: readonly Row[] = [
  composer,
  questionRow,
  permissionRow,
  confirmRow,
  loginRow,
  navLoginRow,
  startupRow,
  historyRow,
  serversRow,
  ticketsRow,
  detailsRow,
  menuFooterRow,
  timePickerRow,
  idEntryRow,
  threadRowsRow,
  drawerRow,
  guideRow,
  settingsRow,
  onboardingRow,
  editorRow,
  canvasRow
];
