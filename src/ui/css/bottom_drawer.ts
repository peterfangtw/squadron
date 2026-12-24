/**
 * The bottom drawer: the frame, its slots, and the column modes.
 * Row, flight and detail rules are css/workflows_mode.ts.
 */

export const css = /* css */ `
  /* The bar's own chrome — the handle, and what it does while the
     sheet is up — is in css/bottom_hub.ts, where the rest of #bottomhub is. It was
     here, which put four blocks about the bar eight files after the bar's own
     sheet: nothing collided, but a \`transition\` added to bottom_hub.ts would have
     been overridden from here without a word. */
  @media (prefers-reduced-motion: no-preference) {
    #bottomdrawer { transition: translate 180ms cubic-bezier(.2, .7, .3, 1),
                          display 180ms allow-discrete; }
    #bottomdrawer[hidden] { translate: 0 100%; }
    @starting-style { #bottomdrawer:not([hidden]) { translate: 0 100%; } }
  }

  /* The sheet. Its own backdrop, never #scrim — that one belongs to
     question.ts down to the click that dismisses it, and resume.ts and
     runpicker.ts both already refused to share it; #bottomdrawer-scrim names itself after
     #pscrim / #rscrim, which made the same refusal.

     22/23 and not the PRD's 20/21: #cafe is 20 (css/cafe.ts) and a portalled
     .fmenu is 20 as well (css/tickets.ts), so 20 ties with both and a tie
     resolves by document order — not something to rest a backdrop on. 22/23 is
     above the cup and still under #scrim (30), #ask (31) and #picker (33).

     **Deliberately below the ask layer, where #picker and #runsheet are above
     it.** Those two sit at 33 over backdrops at 32 because each *is* a question
     being asked; this is a list being managed, and a real question must cover
     it. Do not "fix" the inconsistency.

     translateX is absent here on purpose — the sheet is inset from both edges
     rather than centred — but it is still a stacking context by z-index, and a
     .fmenu opened on a row is portalled for the overflow of #bottomdrawer-body rather
     than for a transform. */
  #bottomdrawer-scrim { position: absolute; inset: 0; z-index: 22; background: rgba(0, 0, 0, .45); }
  /* A portalled menu outranks the sheet it was opened in.
     .fmenu.floating is moved to <body> (kit.ts, wireMenu's portal) and ranks at
     root, where css/tickets.ts gives it 20 — under #bottomdrawer-scrim (22) and #bottomdrawer
     (23). So the row's own Edit / Duplicate / Delete drew *behind* the sheet,
     invisible and unclickable, and jsdom could not see it because jsdom paints
     nothing. 25 is above the sheet and above the chick (24, css/mascot.ts),
     and still under the lightbox (26) and #scrim (30), so a pending question
     covers both. It lifts every .fmenu.floating.

     \`position: fixed; top: auto\` is the other half of this selector, and it
     was declared in css/board.ts for a model menu on a card that no longer
     exists — the specs line is a span again and the menu is the composer's now.
     The \`top: auto\` clears .fmenu's viewport-relative percentage pin. */
  .fmenu.floating { position: fixed; top: auto; z-index: 25; box-sizing: border-box; }
  #bottomdrawer { position: absolute; left: 12px; right: 12px; bottom: 0; z-index: 23;
            box-sizing: border-box; height: min(100%, max(360px, 45%));
            display: flex; flex-direction: column; overflow: hidden;
            border-radius: 12px 12px 0 0;
            border: 1px solid var(--av-menu-border); border-bottom: 0;
            background: var(--av-menu-bg); color: var(--av-menu-fg);
            box-shadow: 0 -14px 40px rgba(0, 0, 0, .5); }
  #bottomdrawer-scrim[hidden], #bottomdrawer[hidden] { display: none; }

  /* The grab bar, so the sheet says it can be pulled shut before anyone tries. */
  #bottomdrawer .pull { flex: none; width: 34px; height: 3px; border-radius: 999px;
                  margin: 7px auto 3px; background: var(--av-fg-3); opacity: .5; }

  #bottomdrawer-head { flex: none; display: flex; align-items: center; flex-wrap: wrap; row-gap: 2px;
            gap: 9px; padding: 5px 12px 9px; border-bottom: 1px solid var(--av-border); }
  #bottomdrawer-head .ttl { font-weight: 600; font-size: var(--av-fs-lg); flex: none; }
  #bottomdrawer-head .x { flex: none; margin-left: auto; min-width: 24px; min-height: 24px; border: 0; background: none;
               color: var(--av-fg-3); cursor: pointer; font-size: var(--av-fs-md); line-height: 1; }
  #bottomdrawer-head .x:hover { color: var(--av-fg); }

  /* Both columns scroll within the remaining space so changing the detail
     keeps the list under the pointer. Modes only set the track widths. */
  #bottomdrawer { --bd-list: minmax(0, 1fr); --bd-detail: minmax(0, 44%); }
  #bottomdrawer-body { flex: 1; min-height: 0; padding: 6px 6px 8px; position: relative;
            display: grid; grid-template-columns: var(--bd-list) var(--bd-detail);
            gap: 8px; overflow: hidden; }
  /* \`position: relative\` is the drag's, not the layout's: the drop line is
     absolute inside this column and the rows' \`offsetTop\` is read against it,
     so the line rides the scroll instead of being repainted on every frame of
     one. */
  #bottomdrawer-body .bdlist { min-height: 0; overflow-y: auto; position: relative; }
  #bottomdrawer-body .bddetail { min-height: 0; overflow-y: auto;
                      padding: 2px 4px 0 10px;
                      border-left: 1px solid var(--av-border); }
  /* Same tracks as #bottomdrawer-body, so the field ends where the list does. The right
     cell stays empty and the two columns still start together under it. */
  #bottomdrawer-find { flex: none; min-width: 0; display: grid;
            grid-template-columns: var(--bd-list) var(--bd-detail);
            gap: 8px; padding: 6px 6px 0; }
  #bottomdrawer-filter { grid-column: 1; width: 100%; min-width: 0; box-sizing: border-box;
              margin: 0; padding: 4px 8px; font: inherit;
              font-size: var(--av-fs-md); color: var(--av-fg);
              background: var(--av-input-bg); border: 1px solid var(--av-border);
              border-radius: 5px; }
  #bottomdrawer-foot { flex: none; display: flex; align-items: center; gap: 10px;
            padding: 7px 12px; border-top: 1px solid var(--av-border);
            font-size: var(--av-fs-md); color: var(--av-fg-3); }

  /* Remote's messengers are a short list. Cap that column and let setup take
     the width. The percentage is the cap on a narrow sheet, so the fields
     keep a column. */
  #bottomdrawer.remote { --bd-list: min(260px, 42%); --bd-detail: minmax(0, 1fr); }

  #bottomdrawer.columns .bdlist { display: flex; flex-direction: column; overflow: hidden; }
  #bottomdrawer.columns .bdlist > .column-head { flex: none; }
  #bottomdrawer.warm .sessions, #bottomdrawer.remote .messengers { flex: 1; min-height: 0; overflow-y: auto; }
  #bottomdrawer.warm .bdlist > .mrow { flex: none; border-top: 1px solid var(--av-border);
                                 border-radius: 0; padding: 10px 11px; }
  #bottomdrawer.remote .bdlist > .mrow { flex: none; border-bottom: 1px solid var(--av-border);
                                   border-radius: 0; padding: 10px 11px; }
  #bottomdrawer.remote .pinned { flex: none; border-top: 1px solid var(--av-border);
                           padding-bottom: 10px; }
  /* Keep-awake has no inner scroller: the tile and two switches are short, so
     the list column scrolls whole if the sheet is ever that low. */
  #bottomdrawer.awake .bdlist { overflow-y: auto; }
  #bottomdrawer.awake .bdlist > .mrow { flex: none; border-radius: 0; padding: 10px 11px; }
  #bottomdrawer.awake .bdlist > .mhead { flex: none; padding: 12px 11px 0; }
  #bottomdrawer.awake .bdlist > .mhead + .mrow { min-height: 32px; padding: 4px 11px; }
  /* The master switch carries the hold: state beside its name, why as its
     detail, the lease as a hairline on its foot — the cup's level, flattened.
     Tones are the card's hues. */
  #bottomdrawer.awake .bdlist > .awake-now { position: relative; padding-bottom: 14px; }
  #bottomdrawer.awake .awake-now .name { font: inherit; }
  #bottomdrawer.awake .awake-now .state { display: inline-flex; align-items: center; gap: 5px;
                    margin-left: 8px; font-weight: 400; font-size: var(--av-fs-md);
                    color: var(--av-fg-2); font-variant-numeric: tabular-nums; }
  #bottomdrawer.awake .awake-now .dot { --dot: 6px; background: var(--st, var(--av-fg-3)); }
  #bottomdrawer.awake .awake-now[data-tone="on"] { --st: var(--av-green); }
  #bottomdrawer.awake .awake-now[data-tone="held"] { --st: var(--av-orange); }
  #bottomdrawer.awake .awake-now[data-tone="held"] .state { color: var(--av-orange); }
  #bottomdrawer.awake .awake-now .left::before { content: "· "; }
  #bottomdrawer.awake .awake-now .bar { position: absolute; left: 11px; right: 11px; bottom: 4px;
                    height: 2px; border-radius: 1px; overflow: hidden;
                    background: color-mix(in srgb, var(--av-fg) 10%, transparent); }
  #bottomdrawer.awake .awake-now .bar i { display: block; height: 100%; background: var(--av-focus); }
  #bottomdrawer.awake .awake-cfg { display: grid; grid-template-columns: minmax(0, 1fr) auto;
                    gap: 3px 12px; align-items: center; padding: 7px 0;
                    border-top: 1px solid var(--av-border); font-size: var(--av-fs-md); }
  #bottomdrawer.awake .column-head + .awake-cfg { border-top: 0; }
  #bottomdrawer.awake .awake-cfg .label { display: flex; align-items: center; gap: 6px;
                    min-width: 0; font-weight: 400; }
  #bottomdrawer.awake .awake-cfg .val { grid-column: 2;
                    font-variant-numeric: tabular-nums; white-space: nowrap; }
  #bottomdrawer.awake .awake-cfg-note { margin: 10px 0 0; color: var(--av-fg-2);
                    font-size: var(--av-fs-md); line-height: 1.5; }
  #bottomdrawer.agents { --bd-list: min(290px, 32%); --bd-detail: minmax(0, 1fr); }
  #bottomdrawer.agents .bdlist { overflow-y: auto; }
  #bottomdrawer.agents .bdlist > .mrow { flex: none; padding: 11px; border-radius: 5px; }
  #bottomdrawer.agents .bdlist .d { overflow-wrap: anywhere; }
  #bottomdrawer.agents .bddetail > .mrow { flex: none; border-radius: 0; padding: 10px 11px;
                    border-top: 1px solid var(--av-border); }
  #bottomdrawer.agents .dual-config {
    display: flex; margin: 6px 8px 12px; border: 1px solid var(--av-input-border);
    border-radius: 6px; background: var(--av-input-bg);
  }
  #bottomdrawer.agents .dual-config .mwrap { flex: 2; min-width: 0; }
  #bottomdrawer.agents .dual-config .mwrap + .mwrap { flex: 1; min-width: 105px; border-left: 1px solid var(--av-input-border); }
  #bottomdrawer.agents .dual-config .mrow { flex-direction: column; align-items: flex-start; border: none; padding: 10px 12px; gap: 6px; }
  #bottomdrawer.agents .dual-config .mrow .t { color: var(--av-muted); font-size: var(--av-fs-md); }
  #bottomdrawer.agents .dual-config .mrow .d { display: none; }
  #bottomdrawer.agents .dual-config .val { width: 100%; overflow-wrap: anywhere; justify-content: space-between; color: var(--av-input-fg); }
  #bottomdrawer.agents .dual-config .mrow .val .into { border: 3.5px solid transparent; border-top-color: currentColor; border-bottom: none; }
  @container board (max-width: 680px) {
    #bottomdrawer.agents .dual-config { margin-inline: 2px; }
    #bottomdrawer.agents .dual-config .mrow { padding-inline: 6px; }
    #bottomdrawer.agents .dual-config .mwrap + .mwrap { min-width: 92px; }
  }
  @container board (max-width: 480px) {
    #bottomdrawer.agents .dual-config { flex-direction: column; }
    #bottomdrawer.agents .dual-config .mwrap + .mwrap {
      min-width: 0; border-left: 0; border-top: 1px solid var(--av-input-border);
    }
  }
  #bottomdrawer.agents .bddetail > .column-head { flex-wrap: wrap; align-items: center; gap: 4px 12px; }
  #bottomdrawer.agents .mcpgo .dot { --dot: 6px; display: inline-block;
    margin: 0 5px 1px 0; background: var(--av-fg-3); }
  #bottomdrawer.agents .mcpgo.connected .dot { background: var(--av-green); }
  #bottomdrawer.agents .mcpgo.needs .d { color: var(--av-orange); }
  #bottomdrawer.agents .mcpgo.needs .dot { background: currentColor; }
  @container (max-width: 680px) {
    #bottomdrawer.agents #bottomdrawer-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    #bottomdrawer.agents .bdlist { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    #bottomdrawer.agents .bdlist > .mrow { padding: 5px 8px; min-height: 32px; }
    #bottomdrawer.agents .bdlist :is(.val, .d) { display: none; }
    #bottomdrawer.agents .mcpgo.needs .t { color: var(--av-orange); }
    #bottomdrawer.agents .bddetail { border: 0; border-top: 1px solid var(--av-border); padding: 8px 4px 0; }
  }
  #bottomdrawer.agents .bdlist > .mrow:focus-visible { outline: 2px solid var(--av-focus); outline-offset: -2px; }
  .reply-worker { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
                  gap: 6px 12px; padding: 10px 11px; min-height: 48px; box-sizing: border-box;
                  border-top: 1px solid var(--av-border); }
  .reply-worker-pills { display: flex; flex-wrap: wrap; justify-content: flex-end;
                        gap: 4px; min-width: 0; max-width: 100%; margin-left: auto; }
  .reply-worker .fwrap { min-width: 0; max-width: 100%; }
  .reply-worker .fpill { min-width: 0; color: var(--av-menu-fg); opacity: 1;
                        background: var(--av-input-bg); }
  .reply-worker .fpill:hover { border-color: var(--av-menu-fg); }
  .reply-worker .fpill:focus-visible { outline: 1px solid var(--av-focus); outline-offset: 1px; }
  .reply-worker .fpill:disabled { cursor: default; opacity: .6; border-color: var(--av-border); }
  #bottomdrawer.agents .reply-idle { cursor: default; }
  #bottomdrawer.agents .reply-idle:hover { background: none; }
  #bottomdrawer.agents .group { margin: 2px 0 10px; }
  #bottomdrawer.agents .ghead { display: flex; align-items: baseline; gap: 8px; padding: 6px 0 4px;
                    font-size: var(--av-fs-md); font-weight: 600; color: var(--av-fg); }
  #bottomdrawer.agents .ghead .when { font-weight: 400; color: var(--av-fg-3); }
  #bottomdrawer.agents .verb { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 10px;
                    align-items: baseline; padding: 5px 0; border-top: 1px solid var(--av-border);
                    font-size: var(--av-fs-md); }
  #bottomdrawer.agents .ghead + .verb { border-top: 0; }
  #bottomdrawer.agents .verb code { font-family: var(--vscode-editor-font-family);
                    font-size: var(--av-fs-md); color: var(--av-fg); }
  #bottomdrawer.agents .verb .what { color: var(--av-fg-2); line-height: 1.45; }
  #bottomdrawer.agents .group.gated.off .verb { opacity: .45; }
  #bottomdrawer.agents .refusal { margin: 6px 0 0; padding: 7px 9px; border-radius: 6px;
                    font-size: var(--av-fs-md); line-height: 1.5; color: var(--av-fg-2);
                    background: color-mix(in srgb, var(--av-fg) 5%, transparent); }
  #bottomdrawer.agents .refusal q { color: var(--av-fg); }
  /* #bottomdrawer-foot sets display:flex, which beats the hidden attribute. */
  /* display:grid on #bottomdrawer-find beats the hidden attribute, as display:flex does on the foot. */
  #bottomdrawer-find[hidden], #bottomdrawer-foot[hidden], #bottomdrawer-note[hidden] { display: none; }
  #bottomdrawer-note { flex: 1 0 100%; padding: 0; color: var(--av-fg-2); font-size: var(--av-fs-md); }
  /* A directory name is a name. .mhead uppercases every other menu head. */
  #bottomdrawer .mhead { font-weight: 600; color: var(--av-fg-2); }
  #bottomdrawer .mhead.dir { font-size: var(--av-fs-md); font-weight: 400;
                            text-transform: none; letter-spacing: 0; padding-top: 9px; }
  /* Caps over the rows: at a row name's size a head reads as one more row.
     Both heads line up across the rule: the detail column's 2px top padding
     comes off its head's margin. */
  #bottomdrawer.columns .column-head { display: flex; align-items: baseline;
                              justify-content: space-between; gap: 12px;
                              margin: 6px 11px 4px; }
  #bottomdrawer.columns .bddetail .column-head { margin: 4px 0 4px; }
  #bottomdrawer.columns .column-title { margin: 0; font-size: var(--av-fs-sm); font-weight: 600;
                               text-transform: uppercase; letter-spacing: .08em;
                               color: var(--av-fg-2); }
  /* Right edge over what it counts. */
  #bottomdrawer.columns .column-head .summary { font-size: var(--av-fs-md); font-weight: 400; color: var(--av-fg-2);
                                       font-variant-numeric: tabular-nums; }
  #bottomdrawer.columns .column-head .summary:empty { display: none; }
  #bottomdrawer.warm .ttl-field { display: grid; grid-template-columns: minmax(0, 1fr) auto;
                            gap: 3px 12px; align-items: center; padding: 7px 0;
                            font-size: var(--av-fs-md); }
  #bottomdrawer.warm .ttl-field .label { display: flex; align-items: center; gap: 6px;
                                  min-width: 0; }
  #bottomdrawer.warm .ttl-field .bmwrap { flex: none; width: 13px; height: 13px; }
  #bottomdrawer.warm .ttl-field .bmwrap svg { display: block; width: 13px; height: 13px; }
  /* 14px of ink, 24px of target: the ::before claims the gap, the same way
     .icon does, so the row stays the height of the label. */
  #bottomdrawer .why { position: relative; flex: none; display: inline-flex;
                 align-items: center; justify-content: center;
                 width: 14px; height: 14px; margin: 0; padding: 0;
                 border: 0; background: none; color: var(--av-fg-3);
                 cursor: help; line-height: 0; }
  #bottomdrawer .why::before { content: ''; position: absolute; inset: -5px; }
  #bottomdrawer .why:hover { color: var(--av-fg); }
  #bottomdrawer.warm .ttl-field .minutes { grid-column: 2; grid-row: 1; display: inline-flex;
                                     align-items: center; gap: 5px;
                                     font-variant-numeric: tabular-nums;
                                     color: var(--av-fg); }
  /* Three digits wide: the largest bound is 480. The --av-input-* names are
     the host's --vscode-input-* under the default theme, and each Squadron
     theme's own field colours otherwise. */
  #bottomdrawer :is(.ttl-field, .reply-idle) .num { width: calc(3ch + 14px); box-sizing: border-box;
                                 padding: 2px 6px; border-radius: 4px; text-align: right;
                                 font: inherit; font-variant-numeric: tabular-nums;
                                 color: var(--av-input-fg);
                                 background: var(--av-input-bg);
                                 border: 1px solid var(--av-input-border); }
  #bottomdrawer .reply-idle .num { width: calc(5ch + 14px); }
  #bottomdrawer :is(.ttl-field, .reply-idle) .num:focus { outline: 1px solid var(--av-focus);
                                       outline-offset: -1px;
                                       border-color: var(--av-focus); }
  #bottomdrawer.warm .ttl-field .unit { color: var(--av-fg-2); }
  #bottomdrawer.warm .ttl-field.buffer { border-top: 1px solid var(--av-border);
                                   margin-top: 9px; padding-top: 14px; }
  #bottomdrawer.columns .mrow { width: 100%; min-height: 48px; text-align: left; }
  #bottomdrawer.columns .mrow .txt { min-width: 0; }
  #bottomdrawer.columns .mrow :is(.t, .d) { white-space: normal;
                                                 overflow-wrap: anywhere; }
  #bottomdrawer.columns .mrow .d { font-size: var(--av-fs-md); line-height: 1.5; }
  #bottomdrawer.warm .mrow .d { font-variant-numeric: tabular-nums; }
  #bottomdrawer.columns .fnone { padding: 24px 11px; font-size: var(--av-fs-md); }
  /* Remote's messengers: the ticket filter's drilled row, the mark first and
     the link's dot before its word. The mark is drawn at the size .bdetail
     draws a brand (css/auth.ts); one not built yet goes grey with its label. */
  #bottomdrawer.remote .messengers { container: remote-messengers / inline-size; }
  #bottomdrawer.remote .mrow.pick { display: grid; grid-template-columns: 14px max-content minmax(0, 1fr);
                              gap: 4px 10px; }
  #bottomdrawer.remote .mrow.pick .t { white-space: nowrap; }
  #bottomdrawer.remote .mrow.pick .val { display: block; min-width: 0; white-space: normal;
                                   overflow-wrap: anywhere; text-align: right; line-height: 1.5; }
  #bottomdrawer.remote .mrow.pick .val .mdot { display: inline-block; vertical-align: middle; margin-right: 6px; }
  #bottomdrawer.remote .mrow.pick .val .into { display: inline-block; vertical-align: middle; margin-left: 6px; }
  @container remote-messengers (max-width: 240px) {
    #bottomdrawer.remote .mrow.pick { grid-template-columns: 14px minmax(0, 1fr); }
    #bottomdrawer.remote .mrow.pick .val { grid-column: 2; text-align: left; }
  }
  #bottomdrawer.remote .mrow.pick .bmwrap, #bottomdrawer.remote .mrow.pick .bmwrap svg {
    flex: none; display: block; width: 14px; height: 14px; }
  #bottomdrawer.remote .mrow.pick[aria-disabled="true"] .bmwrap { filter: grayscale(1); opacity: .5; }
  #bottomdrawer.remote .mdot { flex: none; width: 6px; height: 6px; border-radius: 50%;
                         box-sizing: border-box; background: var(--st, transparent); }
  #bottomdrawer.remote .mdot.pending { --st: var(--av-blue); }
  #bottomdrawer.remote .mdot.live { --st: var(--av-green); }
  #bottomdrawer.remote .mdot.fault { --st: var(--av-red); }
  #bottomdrawer.remote .mdot.off { border: 1px solid var(--av-fg-3); }
  #bottomdrawer.remote .mdot.elsewhere { border: 1px solid var(--av-fg-2); }
  #bottomdrawer.remote .mdot.unset { border: 1px solid var(--av-yellow); }
  /* What is said under the switch. The warning box is the board's orange at
     a border's weight: a caution, not a failure. */
  #bottomdrawer.remote :is(.remote-reason, .remote-refused, .remote-hint) {
    margin: 8px 11px 0; font-size: var(--av-fs-md); line-height: 1.5; overflow-wrap: anywhere; }
  #bottomdrawer.remote .remote-reason { color: var(--av-fg-2); }
  #bottomdrawer.remote .remote-refused { color: var(--av-red); }
  #bottomdrawer.remote .remote-hint { color: var(--av-fg-3); }
  #bottomdrawer.remote .remote-warn { display: flex; align-items: center; gap: 10px;
                                margin: 8px 11px 0; padding: 8px 10px; border-radius: 5px;
                                border: 1px solid color-mix(in srgb, var(--av-orange) 50%, transparent);
                                font-size: var(--av-fs-md); line-height: 1.5; }
  #bottomdrawer.remote .remote-warn .txt { flex: 1; min-width: 0; }
  #bottomdrawer.remote .remote-warn .fbtn { flex: none; }
  /* The right column: sections in Warm's .ttl-field type, each row a label,
     a value and its presses. */
  #bottomdrawer.remote .sect + .sect { margin-top: 14px; }
  #bottomdrawer.remote .column-head .lead { display: flex; align-items: center; gap: 6px; }
  #bottomdrawer.remote .field { display: grid; grid-template-columns: minmax(0, 1fr) auto auto;
                          gap: 3px 10px; align-items: center; padding: 5px 0;
                          font-size: var(--av-fs-md); }
  #bottomdrawer.remote .field .k { display: flex; align-items: center; gap: 6px; min-width: 0;
                             overflow-wrap: anywhere; }
  #bottomdrawer.remote .field .v { color: var(--av-fg-3); }
  #bottomdrawer.remote .field .v.set { color: var(--av-fg); }
  #bottomdrawer.remote .field .acts { display: flex; gap: 6px; }
  #bottomdrawer.remote .field .fbtn { padding: 1px 8px; }
  #bottomdrawer.remote .remote-id .k { font-family: var(--vscode-editor-font-family, monospace); }
  #bottomdrawer.remote .remote-forget { display: flex; justify-content: flex-end; gap: 6px; }
  #bottomdrawer.remote .remote-forget .ask { color: var(--av-warn-border); margin-right: auto; }
  #bottomdrawer.remote .remote-x { border: 0; background: none; color: var(--av-fg-3); cursor: pointer;
                             min-width: 24px; min-height: 24px; padding: 0; line-height: 0;
                             display: inline-grid; place-items: center; }
  #bottomdrawer.remote .remote-x:hover { color: var(--av-fg); }
  #bottomdrawer.remote .remote-allow { display: flex; gap: 8px; padding: 5px 0; }
  #bottomdrawer.remote .remote-allow input { flex: 1; min-width: 0; box-sizing: border-box;
                                       padding: 3px 7px; border-radius: 4px; font: inherit;
                                       font-size: var(--av-fs-md); color: var(--av-input-fg);
                                       background: var(--av-input-bg);
                                       border: 1px solid var(--av-input-border); }
  #bottomdrawer.remote .remote-allow input::placeholder { color: var(--av-fg-3); }
  #bottomdrawer.remote .remote-allow input:focus { outline: 1px solid var(--av-focus);
                                             outline-offset: -1px; border-color: var(--av-focus); }
  #bottomdrawer.remote .remote-failed { margin: 4px 0 0; color: var(--av-red);
                                  font-size: var(--av-fs-md); }
  /* An account or a space the messenger cannot use: the row's id struck in
     red, and why on its own line under it. */
  #bottomdrawer.remote .remote-id.bad .k { color: var(--av-red); text-decoration: line-through; }
  #bottomdrawer.remote .remote-problem { margin: 0 0 4px; color: var(--av-red);
                                   font-size: var(--av-fs-md); line-height: 1.5;
                                   overflow-wrap: anywhere; }
  #bottomdrawer.remote .remote-space .v.set { font-family: var(--vscode-editor-font-family, monospace); }
  #bottomdrawer.remote .remote-found { display: flex; align-items: center; gap: 10px; margin: 0 0 4px;
                                 font-size: var(--av-fs-md); color: var(--av-fg-2); }
  #bottomdrawer.remote .remote-found .txt { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  #bottomdrawer.remote .remote-found .fbtn { flex: none; padding: 1px 8px; }
  /* The check: one verdict row, and under a check that did not pass, the
     steps as a checklist. A step's mark is its number until the check says
     done or failed. */
  #bottomdrawer.remote .verdict .k { font-weight: 500; }
  #bottomdrawer.remote .verdict.ok .k { color: var(--av-green); }
  #bottomdrawer.remote .verdict.bad .k { color: var(--av-red); }
  #bottomdrawer.remote .verdict.warn .k { color: var(--av-orange); }
  #bottomdrawer.remote .verdict:is(.busy, .todo) .k { color: var(--av-fg-2); }
  #bottomdrawer.remote .checklist { margin: 2px 0 0 6px; padding-left: 10px;
                              border-left: 1px solid var(--av-border); }
  #bottomdrawer.remote .mk { flex: none; width: 14px; text-align: center;
                       font-variant-numeric: tabular-nums; color: var(--av-fg-3); }
  #bottomdrawer.remote .mk.st-done { color: var(--av-green); }
  #bottomdrawer.remote .mk.st-failed { color: var(--av-red); }
  #bottomdrawer.remote .gstep.st-done .stepname { color: var(--av-fg-2); }
  /* Interactions: labelled, empty, and plainly a placeholder. */
  #bottomdrawer.remote .slot { margin-top: 4px; padding: 14px 12px; border-radius: 6px;
                         border: 1px dashed var(--av-border); text-align: center;
                         color: var(--av-fg-3); font-size: var(--av-fs-md); }
  /* held and cold are the card's own cache heat (.since.warm, .since.cold in
     css/board.ts), so a row and its card never disagree about one cache. */
  #bottomdrawer .st.next { color: var(--av-fg-2); }
  #bottomdrawer .st.held { color: var(--av-orange); }
  #bottomdrawer .st.cold { color: var(--av-red); font-weight: 600; }
  #bottomdrawer .st.no, #bottomdrawer .st.quiet { color: var(--av-fg-3); }
  /* A switch that refuses: aria-disabled rather than disabled, so the row
     still takes focus and its reason is read. Only the press is dead. */
  #bottomdrawer .mrow[aria-disabled="true"] { cursor: default; }
  #bottomdrawer .mrow[aria-disabled="true"]:hover { background: none; }
  #bottomdrawer .mrow[aria-disabled="true"] .t { color: var(--av-fg-3); }
  #bottomdrawer .mrow[aria-disabled="true"] .sw { opacity: .4; }
  /* The configuration column is 44% of the board. Below this it cannot hold
     the minutes beside the name, so the figure drops under the label. */
  @container (max-width: 560px) {
    #bottomdrawer.warm .bddetail { padding-left: 8px; padding-right: 4px; }
    #bottomdrawer.warm .ttl-field { grid-template-columns: 1fr; gap: 3px; }
    #bottomdrawer.warm .ttl-field .minutes { grid-column: 1; grid-row: auto; margin-top: 3px; }
  }


  #bottomdrawer.routines { --bd-list: min(260px, 42%); --bd-detail: minmax(0, 1fr);
    font-size: var(--av-fs-md); }
  #bottomdrawer.routines .bdlist { overflow-y: auto; }
  #bottomdrawer.routines :is(.bdlist, .bddetail) > .empty { color: var(--av-fg-2); line-height: 1.5; }
  #bottomdrawer .routine-row { display: grid; grid-template-columns: minmax(0, 1fr) 54px 32px; align-items: start; gap: 6px; padding: 9px 8px; cursor: default; }
  .routine-row.paused .routine-select { color: var(--av-fg-3); }
  .routine-select { grid-column: 1 / -1; grid-row: 1 / 3; display: grid; grid-template-columns: subgrid; grid-template-rows: subgrid; align-items: center; gap: 3px; text-align: left; min-width: 0;
    background: none; border: 0; color: inherit; font: inherit; cursor: pointer; padding: 0; }
  .routine-title { grid-column: 1; min-height: 28px; align-content: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .routine-summary { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: start; gap: 8px; }
  .routine-meta { display: block; font-size: var(--av-fs-md); line-height: 1.35; color: var(--av-fg-3); }
  .routine-state { font-size: var(--av-fs-md); line-height: 1.35; }
  #bottomdrawer.routines .routine-enable { grid-column: 3; grid-row: 1; position: relative; display: inline-flex; align-items: center;
    justify-content: center; width: 32px; min-height: 28px; padding: 0; border-radius: 4px; }
  .routine-enable .txt { display: none; }
  .routine-enable:disabled { cursor: default; opacity: .4; }
  .routine-row-actions { grid-column: 2; grid-row: 1; position: relative; display: flex; gap: 2px; }
  .routine-row.sel .act:not(.action-fill, .action-line, .action-text) { opacity: 1; }
  .routine-delete { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; gap: 7px; }
  .routine-editor { display: flex; flex-direction: column; gap: 12px; padding: 4px 6px 12px; min-width: 0; overflow-wrap: anywhere; }
  .routine-editor input { min-height: 28px; min-width: 0; box-sizing: border-box;
    font: inherit; color: var(--av-fg); background: var(--av-input-bg); border: 1px solid var(--av-input-border); border-radius: 5px; padding: 4px 6px;
    }
  .routine-name { width: 100%; }
  #bottomdrawer .routine-input { padding: 0; }
  .routine-input .compose-editor { max-height: 190px; }
  .routine-cadence { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .routine-cadence .num { width: 72px; }
  .routine-cadence .fpill { min-height: 28px; border-radius: 5px; opacity: 1; color: var(--av-fg); background: var(--av-input-bg); }
  .routine-cadence .fpill:disabled { opacity: .6; cursor: default; }
  .routine-timezone, .routine-status, .routine-last { color: var(--av-fg-3); font-size: var(--av-fs-md); white-space: normal; }
  .routine-status strong { font-weight: 500; color: var(--av-fg); }
  .routine-status .running::before { content: ''; display: inline-block; width: 6px; height: 6px;
    background: var(--av-focus); border-radius: 50%; margin: 0 6px 2px 0; }
  .routine-actions, .routine-controls, .routine-association { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .routine-actions { justify-content: space-between; border-top: 1px solid var(--av-border); padding-top: 12px; }
  .routine-actions button, .routine-error button { min-height: 28px; white-space: nowrap; }
  .routine-edit { width: 78px; justify-content: center; }
  /* :disabled lifts each to (0,3,0), past the sheet's disabled (0,2,0), which
     comes later and would otherwise dim the result to .4. */
  .routine-edit[data-result="saved"]:disabled {
    /* action-exception cascade: a save's result, held disabled for its 1.5 s, reads in full and in its colour */
    color: var(--av-green); border-color: currentColor; opacity: 1; cursor: default; }
  .routine-edit[data-result="failed"]:disabled {
    /* action-exception cascade: a save's result, held disabled for its 1.5 s, reads in full and in its colour */
    color: var(--av-red); border-color: currentColor; opacity: 1; cursor: default; }
  @media (prefers-reduced-motion: no-preference) {
    .routine-edit { transition: color 140ms ease-out, border-color 140ms ease-out; }
  }
  .routine-error { color: var(--av-red); font-size: var(--av-fs-md); display: flex; flex-wrap: wrap; gap: 8px; }
  .routine-error:empty { display: none; }
  .routine-history:empty, .routine-association:empty { display: none; }
  .routine-editor [hidden] { display: none; }
  @container board (max-width: 480px) {
    #bottomdrawer.routines { --bd-list: min(160px, 34%); }
    #bottomdrawer .routine-row { padding-inline: 2px; }
    .routine-editor { padding-inline: 0; }
  }
`;
