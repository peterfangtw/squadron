import * as dom from './dom';
import * as kit from './kit';
import * as numInput from './num_input';

export type TimePicker = {
  wrap: HTMLElement;
  update: (value: string, disabled: boolean) => void;
};

export function timePicker(o: { value: string; onCommit: (value: string) => void }): TimePicker {
  let value = o.value;
  const control = kit.dropdownTrigger(value, 'time-picker');
  control.button.setAttribute('aria-label', 'Local time');
  let hour: HTMLInputElement;
  const menu = kit.opensPopover(
    control.wrap,
    control.button,
    'Choose local time',
    (menu) => {
      let hours = Number(value.slice(0, 2));
      let minutes = Number(value.slice(3, 5));
      const fields = dom.el('div', 'time-picker-fields');
      const field = (
        label: string,
        current: number,
        max: number,
        commit: (next: number) => void
      ): HTMLInputElement => {
        const input = numInput.numInput({ value: current, min: 0, max, label, onCommit: commit });
        const holder = dom.el('label', null, label);
        holder.append(input);
        fields.append(holder);
        return input;
      };
      hour = field('Hours (0–23)', hours, 23, (next) => {
        hours = next;
      });
      field('Minutes (0–59)', minutes, 59, (next) => {
        minutes = next;
      });
      const apply = kit.action({ kind: 'line', tone: 'none' }, 'Set time');
      apply.classList.add('fbtn');
      apply.onclick = () => {
        if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        value = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
        control.label.textContent = value;
        kit.closeMenu();
        o.onCommit(value);
        control.button.focus();
      };
      fields.addEventListener(
        'keydown',
        (event) => {
          if (dom.imeKey(event) || (event.key !== 'Enter' && event.key !== 'Escape')) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.key === 'Enter') apply.click();
          else {
            kit.closeMenu();
            control.button.focus();
          }
        },
        true
      );
      menu.replaceChildren(fields, apply);
    },
    () => hour
  );
  menu.classList.add('time-picker-menu');
  return {
    wrap: control.wrap,
    update: (next, disabled) => {
      value = next;
      control.label.textContent = value;
      control.button.disabled = disabled;
    }
  };
}
