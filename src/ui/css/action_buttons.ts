/**
 * Every ranked action button's paint: three kinds, three tones on the outlined
 * one, and locked in, which a button opts into (`setLocked` in
 * `webview/kit.ts`). The classes come from `ui/action_class.ts`.
 *
 * Ownership is split by property, not by selector. This sheet sets every
 * background, colour, border but its radius, filter, outline, box-shadow,
 * opacity, cursor and font-family; a surface sets everything else (radius,
 * size, weight, padding, margin, line-height). A surface writes the sheet's
 * longhands only through a cascade exception, and there specificity and order
 * decide: the sheet comes late, so the exception must outrank it.
 * `action_buttons_sheet.test.ts` and `action_buttons_rendered.test.ts` hold both.
 */

export const css = /* css */ `
  .action-fill {
    background: var(--av-btn-bg); color: var(--av-btn-fg);
    border: 1px solid var(--av-btn-border);
    cursor: pointer; font-family: inherit;
  }
  .action-line {
    background: none; color: var(--av-fg);
    border: 1px solid var(--av-btn-outline);
    cursor: pointer; font-family: inherit;
  }
  .action-text {
    background: none; color: var(--av-fg-3);
    border: 1px solid transparent;
    cursor: pointer; font-family: inherit;
  }

  /* A tone is a compound on the outlined kind, never a class alone. It has
     no hover of its own: the kind's layer is mixed from currentColor, so a
     tone hovers in its own colour. */
  .action-line.action-danger {
    color: var(--av-red);
    border-color: color-mix(in srgb, var(--av-red) 45%, transparent);
  }
  .action-line.action-warn {
    color: var(--av-warn-border); border-color: var(--av-warn-border);
  }
  /* #send while a turn runs: Enter would queue rather than send, and amber is
     "staged, not gone" across the composer. Ghosted because a 16% amber fill
     over --av-card separated from the box it sits in by 1.02:1; border and
     label measure 4.55–10.42:1 across the palettes. transparent, not
     --av-card: .shell under it paints a mix of --av-fg and --av-lift. */
  .action-line.action-queue {
    background: transparent; color: var(--av-orange); border-color: var(--av-orange);
  }

  /* Locked in: aria-pressed is chosen, aria-expanded is open. The attribute is
     the state, so the paint and what a screen reader says cannot disagree. No
     ring, so focus stays the only one. An open solid button has no paint of its
     own: what it opened is the sign. */
  .action-line:is([aria-pressed="true"], [aria-expanded="true"]) {
    background-color: color-mix(in srgb, var(--av-focus) 20%, transparent);
    border-color: color-mix(in srgb, var(--av-focus) 45%, var(--av-btn-outline));
    color: color-mix(in srgb, var(--av-focus) 40%, var(--av-fg));
  }
  /* Chosen alone: a check on an open Deny would read as already denied. The
     empty alternative text is for a screen reader, which has aria-pressed. */
  :is(.action-fill, .action-line)[aria-pressed="true"]::before {
    content: "✓" / ""; margin-right: 5px; font-weight: 700;
  }

  /* Hover is one layer of the button's own text colour at 8%, laid over
     whatever fill it rests on, so it never introduces the accent and a tone
     tints in its own colour. It excludes the disabled state. */
  .action-fill:hover:not(:disabled, [aria-disabled="true"]) {
    background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent) 0 0);
  }
  .action-line:hover:not(:disabled, [aria-disabled="true"]) {
    background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent) 0 0);
  }
  .action-text:hover:not(:disabled, [aria-disabled="true"]) {
    color: var(--av-fg);
    background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent) 0 0);
  }

  .action-fill:is(:disabled, [aria-disabled="true"]) {
    opacity: .4; cursor: not-allowed;
  }
  .action-line:is(:disabled, [aria-disabled="true"]) {
    opacity: .4; cursor: not-allowed;
  }
  .action-text:is(:disabled, [aria-disabled="true"]) {
    opacity: .4; cursor: not-allowed;
  }

  /* Inset, so focus never changes the footprint and no overflow: hidden
     parent clips it: a 2px accent edge, then a 1px line of the page colour
     that keeps it apart from a solid fill. outline: none drops the UA ring. */
  .action-fill:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--av-focus), inset 0 0 0 3px var(--av-bg); }
  .action-line:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--av-focus), inset 0 0 0 3px var(--av-bg); }
  .action-text:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--av-focus), inset 0 0 0 3px var(--av-bg); }
`;
