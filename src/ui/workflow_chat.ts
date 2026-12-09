type Served = Extract<WorkflowStepReceipt, { kind: 'step' }>;
type Completion = Extract<WorkflowStepReceipt, { kind: 'done' }>;

export function stepTimeline(
  exchanges: readonly ExchangeView[]
): ReadonlyMap<Served, Completion | undefined> {
  const first = new Map<string, Served>();
  const timeline = new Map<Served, Completion | undefined>();
  for (const exchange of exchanges) {
    if ('mark' in exchange) continue;
    for (const block of exchange.blocks) {
      if (!('summary' in block)) continue;
      for (const event of block.workflowSteps ?? []) {
        const key = JSON.stringify([event.run, event.id]);
        const opened = first.get(key);
        if (event.kind === 'step' && !opened) {
          first.set(key, event);
          timeline.set(event, undefined);
        } else if (event.kind === 'done' && opened) {
          timeline.set(opened, event);
        }
      }
    }
  }
  return timeline;
}
