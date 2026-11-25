import type { ReplySourceTurn, SessionHandle } from './adapter';
import { DEFAULT_WORKER } from './claude/reply_suggestions';
import type { Worker, WorkerChoice } from './claude/reply_suggestions';
import type { ReplyAdmission } from './live';
import * as replySource from './reply_source';

type Selection = { handle: SessionHandle; chatLabel: string };
type Candidate = Selection & { source: ReplySourceTurn };
type Publication = { valid: boolean };
type ActiveWorker = { pipe: Worker; publication: Publication };
type Cached = { source: ReplySourceTurn; options: string[]; publication?: Publication };
export const DEFAULT_IDLE_SECONDS = 30;
const JOB_MS = 15_000;

export type Configuration = {
  enabled: boolean;
  executable?: string;
  choice?: WorkerChoice;
  idleSeconds?: number;
  workerTtlMs: number;
};

export class ReplySuggestions {
  private generation = 0;
  private enabled = false;
  private disposed = false;
  private executable?: string;
  private choice = DEFAULT_WORKER;
  private selected?: Selection;
  private running?: { abort: AbortController; done: Promise<void> };
  private worker?: ActiveWorker;
  private stopping?: Promise<void>;
  private idleMs = DEFAULT_IDLE_SECONDS * 1_000;
  private idle?: { since: number; timer: ReturnType<typeof setTimeout> };
  private results = new WeakMap<SessionHandle, Cached>();
  private prediction?: { view: ReplyPredictionView; publication: Publication };

  constructor(
    private readonly open: (
      executable: string | undefined,
      signal: AbortSignal,
      choice: WorkerChoice
    ) => Promise<Worker>,
    private readonly changed: () => void,
    private readonly failure: () => void
  ) {}

  configure({
    enabled,
    executable,
    choice = DEFAULT_WORKER,
    idleSeconds = DEFAULT_IDLE_SECONDS,
    workerTtlMs
  }: Configuration): void {
    if (this.disposed) return;
    const idleMs = Math.min(idleSeconds * 1_000, workerTtlMs);
    const idleChanged = idleMs !== this.idleMs;
    this.idleMs = idleMs;
    if (
      this.enabled === enabled &&
      this.executable === executable &&
      this.choice.model === choice.model &&
      this.choice.effort === choice.effort
    ) {
      if (idleChanged && this.idle) this.scheduleIdle(this.idle.since);
      return;
    }
    this.enabled = enabled;
    this.executable = executable;
    this.choice = choice;
    this.generation++;
    this.results = new WeakMap();
    if (!enabled) this.prediction = undefined;
    this.running?.abort.abort();
    void this.stopWorker();
    this.changed();
  }

  admit(text: string): ReplyAdmission | undefined {
    return this.enabled && !this.disposed
      ? replySource.composerAdmission(text, this.generation)
      : undefined;
  }

  observe(selected?: Selection): void {
    this.selected = selected;
    this.drain();
  }

  lastPrediction(): ReplyPredictionView | null {
    return this.prediction?.view ?? null;
  }

  options(handle?: SessionHandle): { completion: string; options: string[] } | undefined {
    const source = this.current(handle);
    const cached = handle && this.results.get(handle);
    return source
      ? {
          completion: source.id,
          options:
            cached?.source === source && cached.publication?.valid !== false ? cached.options : []
        }
      : undefined;
  }

  async shutdown(): Promise<void> {
    this.disposed = true;
    this.selected = undefined;
    this.prediction = undefined;
    this.running?.abort.abort();
    void this.stopWorker();
    await this.running?.done;
    await this.stopWorker();
  }

  private current(handle?: SessionHandle): ReplySourceTurn | undefined {
    if (!this.enabled || this.disposed) return undefined;
    const source = handle?.replySource;
    return source?.admission.generation === this.generation ? source : undefined;
  }

  private drain(): void {
    if (this.disposed || this.running || this.stopping) return;
    const selected = this.selected;
    const source = this.current(selected?.handle);
    if (!selected || !source || this.results.get(selected.handle)?.source === source) {
      if (this.worker && !this.idle) this.scheduleIdle(performance.now());
      return;
    }
    this.clearIdle();
    const abort = new AbortController();
    const candidate = { ...selected, source };
    const run = { abort, done: Promise.resolve() };
    this.running = run;
    run.done = this.predict(candidate, abort).finally(() => {
      this.running = undefined;
      this.drain();
    });
  }

  private async predict(candidate: Candidate, abort: AbortController): Promise<void> {
    const { handle, source, chatLabel } = candidate;
    const timeout = setTimeout(() => abort.abort(), JOB_MS);
    timeout.unref?.();
    let options: string[] = [];
    let publication: Publication | undefined;
    const authorize = (): boolean =>
      this.selected?.handle === handle && this.current(handle) === source;
    try {
      const worker = this.worker ?? (await this.startWorker(abort.signal));
      abort.signal.throwIfAborted();
      if (!authorize() || worker.pipe.retirement) return;
      const predicted = await worker.pipe.predict(source, { signal: abort.signal, authorize });
      abort.signal.throwIfAborted();
      if (predicted === undefined) return;
      options = predicted;
      publication = worker.publication;
    } catch {
      if (!abort.signal.aborted || this.current(handle) === source) this.failure();
      void this.stopWorker();
    } finally {
      clearTimeout(timeout);
    }
    if (this.current(handle) !== source) return;
    this.results.set(handle, { source, options, publication });
    if (publication?.valid) {
      this.prediction = {
        view: { ...replySource.predictionInput(source), chatLabel, options },
        publication
      };
    }
    if (publication?.valid || this.selected?.handle === handle) this.changed();
  }

  private async startWorker(signal: AbortSignal): Promise<ActiveWorker> {
    const pipe = await this.open(this.executable, signal, this.choice);
    const worker = { pipe, publication: { valid: true } };
    this.worker = worker;
    pipe.onRetire((reason) => {
      if (reason === 'protocol') {
        worker.publication.valid = false;
        if (this.prediction?.publication === worker.publication) this.prediction = undefined;
        this.changed();
      }
      if (this.worker === worker) void this.stopWorker();
    });
    return worker;
  }

  private scheduleIdle(since: number): void {
    this.clearIdle();
    const remaining = since + this.idleMs - performance.now();
    if (remaining <= 0) {
      void this.stopWorker();
      return;
    }
    const timer = setTimeout(() => void this.stopWorker(), Math.ceil(remaining));
    timer.unref?.();
    this.idle = { since, timer };
  }

  private clearIdle(): void {
    clearTimeout(this.idle?.timer);
    this.idle = undefined;
  }

  private stopWorker(): Promise<void> | undefined {
    this.clearIdle();
    if (!this.worker || this.stopping) return this.stopping;
    const worker = this.worker;
    this.stopping = Promise.resolve()
      .then(() => worker.pipe.stop())
      .then(() => {
        this.worker = undefined;
        this.stopping = undefined;
        this.drain();
      });
    void this.stopping.catch(() => this.failure());
    return this.stopping;
  }
}
