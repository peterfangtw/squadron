import type { Rule, Linter } from 'eslint';
export const GUARDED: readonly string[];
export const rules: Record<'exception-reason', Rule.RuleModule>;

export const processor: Linter.Processor;
