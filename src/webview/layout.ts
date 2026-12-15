import * as dom from './dom';
import * as scroll from './chat_scroll';
import * as state from './state';

/** The dock's place in the panel: which side it sits on, how wide it is, the
 * divider drag that changes the width, and the panel state that remembers
 * both. Callers mount it once and read or set the side. */

const preferences = { ...state.saved };

// The floors are #dock's custom properties, so CSS and the drag share one
// figure. CSS clamps the rendered width when the window resizes; the drag
// clamps the saved preference, so an overshoot cannot widen a later reopen.
// A drag applies a width every frame and is read back only once, when it ends:
// `dockPx` is what the box is wearing, so the end has something to hand over.
let dragging = false;
let dockPx = 0;
let floors = { board: 304, dock: 280, divider: 1 };

export function mount(): void {
  floors = readFloors();
  if (dockSide() === 'left') placePanes('left');
  setWidth(preferences.dockWidth ?? Math.round(window.innerWidth * 0.36));
  const divider = dom.$('divider');
  divider.addEventListener('mousedown', (e) => {
    e.preventDefault();
    divider.classList.add('dragging');
    dragging = true;
    // What the thread does with this, and what it costs unsaid: `dockDrag`.
    scroll.dockDrag(true);
    const move = (ev: MouseEvent) =>
      setWidth(dockSide() === 'left' ? ev.clientX : window.innerWidth - ev.clientX);
    const up = () => {
      dragging = false;
      scroll.dockDrag(false);
      save({ dockWidth: dockPx });
      divider.classList.remove('dragging');
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
}

export function dockSide(): DockSide {
  return preferences.dockSide === 'left' ? 'left' : 'right';
}

export function setDockSide(side: DockSide): void {
  if (side === dockSide()) return;
  placePanes(side);
  save({ dockSide: side });
}

function setWidth(px: number): void {
  const ceiling = Math.max(floors.dock, window.innerWidth - floors.divider - floors.board);
  dockPx = Math.max(floors.dock, Math.min(px, ceiling));
  state.dock.style.width = dockPx + 'px';
  // The box wears the width synchronously; only the memory of it waits. Told to
  // the host per frame it is a round-trip per frame for a value the drag is
  // about to replace.
  if (!dragging) save({ dockWidth: dockPx });
}

function readFloors(): typeof floors {
  const style = getComputedStyle(state.dock);
  const read = (name: string, fallback: number): number => {
    const px = Number.parseFloat(style.getPropertyValue(name));
    return Number.isFinite(px) ? px : fallback;
  };
  return {
    board: read('--board-floor', floors.board),
    dock: read('--dock-floor', floors.dock),
    divider: read('--divider-width', floors.divider)
  };
}

/** Moves the panes rather than reversing them with `order`, so tab order and
 * sibling selectors follow what the reader sees. `data-dock-side` is for CSS
 * that hangs a surface off the dock's board-facing edge. */
function placePanes(side: DockSide): void {
  const board = dom.$('board');
  const divider = dom.$('divider');
  if (side === 'left') state.dock.after(divider, board);
  else state.dock.before(board, divider);
  document.body.dataset.dockSide = side;
}

function save(change: PanelState): void {
  Object.assign(preferences, change);
  state.vscode.setState({ ...preferences });
}
