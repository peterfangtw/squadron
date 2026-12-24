/**
 * An action button's classes. One spelling for the webview's builders
 * (`webview/kit.ts` `action`/`setAction`) and the static markup `ui/` writes
 * by hand, so a button's rank is stated once and painted by one sheet,
 * `css/action_buttons.ts`.
 *
 * `tone` is required even where it can only be `none`, so every call states
 * it. Only an outlined button carries a tone: a filled red or a text-only warn
 * is not a rank this panel has.
 */
export type ActionSpec =
  | { kind: 'fill' | 'text'; tone: 'none' }
  | { kind: 'line'; tone: 'none' | 'danger' | 'warn' | 'queue' };

/** Every class `actionClass` can return, and so every class `setAction` removes. */
export const ACTION_TOKENS: readonly string[] = [
  'action-fill',
  'action-line',
  'action-text',
  'action-danger',
  'action-warn',
  'action-queue'
];

/** The kind, then the tone, one space apart; tone `none` adds nothing. */
export function actionClass(spec: ActionSpec): string {
  const kind = `action-${spec.kind}`;
  return spec.tone === 'none' ? kind : `${kind} action-${spec.tone}`;
}
