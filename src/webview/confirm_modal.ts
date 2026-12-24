import * as kit from './kit';
import * as sheet from './sheet';

let cancelPrevious: (() => void) | undefined;

export function confirmModal(
  view: ConfirmationView,
  respond: (actionId: string | undefined) => void
): void {
  cancelPrevious?.();
  let settled = false;
  const modal = sheet.openSheet({
    id: 'cscrim',
    position: 'panel',
    title: view.title,
    modal: true,
    onClose: () => finish()
  });
  cancelPrevious = () => finish();
  modal.body.id = 'confirm-detail';
  modal.body.textContent = view.detail;
  modal.element.setAttribute('aria-describedby', modal.body.id);

  const cancel = kit.action({ kind: 'line', tone: 'none' }, 'Cancel');
  cancel.classList.add('confirm-cancel');
  cancel.autofocus = true;
  cancel.onclick = () => finish();
  modal.foot.append(cancel);
  for (const action of view.actions) {
    // Destructive stays outlined in red: a filled red is not a rank this panel has.
    const button = kit.action(
      action.destructive ? { kind: 'line', tone: 'danger' } : { kind: 'fill', tone: 'none' },
      action.label
    );
    button.classList.add('confirm-go');
    button.onclick = () => finish(action.id);
    modal.foot.append(button);
  }
  cancel.focus({ preventScroll: true });

  function finish(actionId?: string): void {
    if (settled) return;
    settled = true;
    cancelPrevious = undefined;
    modal.close();
    respond(actionId);
  }
}
