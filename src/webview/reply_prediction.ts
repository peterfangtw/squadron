import * as composer from './composer';
import { $, el } from './dom';
import * as layers from './layers';

const view = $('reply-prediction');
const body = $('reply-prediction-body');
const back = $('reply-prediction-back');
const chat = $('chat');
let prediction: ReplyPredictionView | null = null;
let layer: layers.Handle | undefined;

export function available(): boolean {
  return prediction !== null;
}

export function isOpen(): boolean {
  return !view.hidden;
}

export function take(next: ReplyPredictionView | null): void {
  prediction = next;
  if (!isOpen()) return;
  if (next) paint(next);
  else close();
}

export function open(): void {
  if (!prediction || isOpen()) return;
  paint(prediction);
  chat.setAttribute('inert', '');
  view.hidden = false;
  layer = layers.push({
    kind: 'reply-prediction',
    ground: true,
    root: () => [view],
    escape: 'consume',
    close,
    restoreFocus: () => {
      const word = document.querySelector<HTMLElement>('#bottomhub .agents-tab');
      return word?.closest('#bottomhub-overflow') ? $('bottomhub-more') : word;
    }
  });
  back.focus();
}

export function close(): void {
  if (!isOpen()) return;
  view.hidden = true;
  body.replaceChildren();
  chat.removeAttribute('inert');
  layer?.pop();
  layer = undefined;
}

back.onclick = () => {
  close();
  composer.focusBox();
};

function paint(record: ReplyPredictionView): void {
  const source = el('p');
  source.append('Source chat: ', el('strong', null, record.chatLabel));
  const options = el('section');
  options.append(el('h3', null, 'Suggestions'));
  if (record.options.length) {
    const list = el('ol');
    for (const option of record.options) list.append(el('li', null, option));
    options.append(list);
  } else {
    options.append(el('p', null, 'No suggestions returned'));
  }
  body.replaceChildren(
    source,
    excerpt('Submitted request', record.request, record.requestTruncated),
    excerpt('Submitted reply', record.reply, record.replyTruncated),
    options
  );
}

function excerpt(label: string, text: string, truncated: boolean): HTMLElement {
  const section = el('section');
  section.append(el('h3', null, truncated ? `${label} excerpt` : label), el('pre', null, text));
  return section;
}
