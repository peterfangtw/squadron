import * as formatting from './format_controls';
import { icon } from './icons';
import { actionClass } from './action_class';

export function composeInputMarkup({
  prefix = '',
  label = 'Message this session…',
  submit = true
}: { prefix?: string; label?: string; submit?: boolean } = {}): string {
  const markup = `      <div class="shell">
        <!-- Formatting for the selection (webview/formatbar.ts), grouped as
             docs/mockups/composer-formatting.html draws it: marks, blocks,
             code. One tab stop; the arrows walk it. -->
        <div id="formatbar" class="formatbar compose-formatbar" role="toolbar" aria-label="Text formatting">${formatting.formatControls()}</div>
        ${prefix ? '<div id="wattach" class="compose-workflow"></div>' : ''}
        <div class="compose-writing">
          ${prefix ? '' : '<div id="reply-suggestions" role="group" aria-label="Suggested replies" hidden></div>'}
          <!-- The hint is outside the editor so formatting never applies to it.
               The box's emptiness gates its following sibling. -->
          <div class="inputwrap">
            <div id="input" class="empty compose-editor" placeholder="Message this session…"></div>
            <div class="hintghost" aria-hidden="true">
              <span class="hintlabel">Message this session…</span>
              <div class="hintkeys">${icon('enter', 12)}<span> send · &#8679;&#8629; newline</span></div>
            </div>
          </div>
        </div>
        <!-- The controls, and the button they sit beside. What is left on this
             row is state: the instruction moved to the ghost line above, but a
             held queue is something happening to the session rather than
             something learned once, and a reader who has to click into the box
             to find it will not find it. -->
        <div id="hintrow" class="compose-footer">
          <!-- In this row and not beside the box: it is disabled with the hint
               and the send button when the selected session takes no input,
               which is the same reason those two are here.

               The cluster holds the auto margin rather than the clip, so Send
               stays pinned to the right whatever is in it — the model pill is
               webview/composer.ts's and comes and goes with the session.
               mockups/composer-shell.html §3 states the same rule about the
               hint: put the margin on something optional and the row's layout
               depends on that thing existing. -->
          <span id="ctools" class="compose-tools">
            <button class="icon compose-attach" id="fattach" data-tip="Attach a file" aria-label="Attach a file" >${icon('paperclip', 13)}</button>
          </span>
          ${
            submit
              ? `<span class="compose-submit">
            <button class="icon" id="chat-handoff" type="button" data-tip="Handoff" aria-label="Handoff" hidden>${icon('external')}</button>
            <button id="send" type="button" aria-label="Send" class="compose-send ${actionClass({ kind: 'fill', tone: 'none' })}">Send</button>
          </span>`
              : ''
          }
        </div>
      </div>`;
  return markup
    .replace(/id="([^"]+)"/g, (_match, id: string) => `id="${prefix}${id}"`)
    .replaceAll('Message this session…', label);
}
