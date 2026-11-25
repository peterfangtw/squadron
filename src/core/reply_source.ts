import type { ReplySourceTurn } from './adapter';
import type { ReplyAdmission } from './live';
import type { RecordLine } from './record';

const REQUEST_BYTES = 1024;
const REPLY_BYTES = 3072;

function suffix(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const bytes = Buffer.from(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  let at = bytes.length - maxBytes;
  while (((bytes[at] ?? 0) & 0xc0) === 0x80) at++;
  return { text: bytes.subarray(at).toString(), truncated: true };
}

export function composerAdmission(text: string, generation: number): ReplyAdmission | undefined {
  const plain = text.trim();
  if (!plain || plain.startsWith('/')) return undefined;
  return { ...suffix(plain, REQUEST_BYTES), generation };
}

export function predictionInput(source: ReplySourceTurn): ReplyPredictionInput {
  return {
    request: source.admission.text,
    reply: source.reply,
    requestTruncated: source.admission.truncated,
    replyTruncated: source.truncated
  };
}

/** One live write's finalized root prose. The provider owns correlation. */
export class ReplySource {
  private active?: Omit<ReplySourceTurn, 'reply' | 'truncated'>;
  private prose = '';
  private truncated = false;
  private result?: ReplySourceTurn;

  start(id: string, generation: number, admission?: ReplyAdmission): void {
    this.clear();
    if (admission) this.active = { id, generation, admission };
  }

  matches(id: string | undefined): boolean {
    return this.active !== undefined && this.active.id === id;
  }

  take(lines: readonly RecordLine[]): void {
    if (!this.active) return;
    for (const line of lines) {
      if (!('role' in line) || line.role !== 'assistant' || line.maintenance) continue;
      if (line.cut) {
        this.clear();
        return;
      }
      const text = line.blocks
        ?.flatMap((block) => ('text' in block ? [block.text] : []))
        .join('\n');
      if (!text?.trim()) continue;
      const bounded = suffix(this.prose ? this.prose + '\n' + text : text, REPLY_BYTES);
      this.prose = bounded.text;
      this.truncated ||= bounded.truncated;
    }
  }

  finish(success: boolean): boolean {
    const active = this.active;
    this.active = undefined;
    if (!active || !success || !this.prose.trim()) {
      this.prose = '';
      return false;
    }
    this.result = { ...active, reply: this.prose, truncated: this.truncated };
    this.prose = '';
    return true;
  }

  current(generation: number): ReplySourceTurn | undefined {
    const result = this.result;
    return result?.generation === generation ? result : undefined;
  }

  started(): void {
    this.result = undefined;
  }

  clear(): void {
    this.active = this.result = undefined;
    this.prose = '';
    this.truncated = false;
  }
}
