/**
 * A reference to one workflow, as text an agent can act on:
 * `the "Do Stuff" workflow (--workflow-id do-stuff)`.
 *
 * It names a workflow and starts nothing. `squadron-step start` and
 * `squadron-spawn` both take the flag, so the sentence around the reference
 * decides which one runs. The spelling was probed on Claude and Grok
 * (`TASK_*_workflow_mentions.md`, Notes).
 *
 * A phrase rather than `@workflow[label][id]`, because a label may itself hold
 * brackets (`[QA] CRAP Score`). A leaf, like `ticket_ref.ts`, for the webview.
 */

export type WorkflowRef = { label: string; id: string };

const REF = /(?<![\p{L}\p{N}_-])the "([^"\r\n]+)" workflow \(--workflow-id ([\w.-]+)\)/gu;

/** The reference, or nothing when `findWorkflows` could not read it back. */
export function workflowRef(label: string, id: string): string | undefined {
  const text = `the "${label}" workflow (--workflow-id ${id})`;
  const [hit] = findWorkflows(text);
  return hit?.text === text ? text : undefined;
}

/** Every reference in `text`, left to right. */
export function findWorkflows(text: string): (WorkflowRef & { at: number; text: string })[] {
  return [...text.matchAll(REF)].map((m) => ({
    at: m.index,
    text: m[0],
    label: m[1] ?? '',
    id: m[2] ?? ''
  }));
}
