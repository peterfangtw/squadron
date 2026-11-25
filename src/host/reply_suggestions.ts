import * as vscode from 'vscode';
import * as prediction from '../core/claude/reply_suggestions';
import * as cacheTtl from '../core/cache_ttl';
import * as platform from '../core/platform';
import * as suggestions from '../core/reply_suggestions';
import { WARM_LIMITS } from '../core/warm_policy';
import { readWarmPolicy } from './sessions';

export const ENABLED = 'replySuggestions.enabled';
export const WORKER = 'replySuggestions.worker';
export const IDLE_SECONDS = 'replySuggestions.idleSeconds';

const IDLE_LIMITS = { min: 1, max: WARM_LIMITS.ttlMinutes.max * 60 };

export const available = platform.select({
  darwin: () => true,
  win32: () => false,
  posix: () => false
});

function read(): {
  enabled: boolean;
  choice: prediction.WorkerChoice;
  executable: string | undefined;
  idleSeconds: number;
} {
  const settings = vscode.workspace.getConfiguration('squadron');
  return {
    enabled: available && settings.inspect(ENABLED)?.globalValue === true,
    choice:
      prediction.workerChoice(settings.inspect(WORKER)?.globalValue) ?? prediction.DEFAULT_WORKER,
    executable: settings.inspect<string>('claudePath')?.globalValue,
    idleSeconds:
      normalizeIdleSeconds(settings.inspect(IDLE_SECONDS)?.globalValue) ??
      suggestions.DEFAULT_IDLE_SECONDS
  };
}

export function configuration(): suggestions.Configuration {
  return {
    ...read(),
    workerTtlMs: cacheTtl.ttlFor(prediction.WORKER_PROVIDER, readWarmPolicy()).ttlMs
  };
}

export function view(): Pick<StateMessage, 'replySuggestionsEnabled' | 'replySuggestionWorker'> {
  if (!available) return {};
  const { enabled, choice, idleSeconds } = read();
  return {
    replySuggestionsEnabled: enabled,
    replySuggestionWorker: {
      ...choice,
      models: prediction.WORKER_MODELS,
      idle: { seconds: idleSeconds, ...IDLE_LIMITS }
    }
  };
}

export async function writeWorker(model: unknown, effort: unknown): Promise<void> {
  if (!available) return;
  const choice = prediction.workerChoice({ model, effort });
  if (!choice) return;
  await vscode.workspace
    .getConfiguration('squadron')
    .update(WORKER, choice, vscode.ConfigurationTarget.Global);
}

export async function writeIdleSeconds(value: unknown): Promise<void> {
  if (!available) return;
  const seconds = normalizeIdleSeconds(value);
  if (seconds === undefined) return;
  await vscode.workspace
    .getConfiguration('squadron')
    .update(IDLE_SECONDS, seconds, vscode.ConfigurationTarget.Global);
}

function normalizeIdleSeconds(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(IDLE_LIMITS.max, Math.max(IDLE_LIMITS.min, Math.round(value)));
}
