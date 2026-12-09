import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const PREFIX = '[squadron-workflow-event:v1 ';
const MAX_RECEIPT = 4096;
const MAX_OUTPUT = 64 * 1024;

type Step = Extract<WorkflowStepReceipt, { kind: 'step' }>;
type Done = Extract<WorkflowStepReceipt, { kind: 'done' }>;
export type StepStamp = { session: string } & (
  (Omit<Step, 'prompt'> & { promptLength: number }) | Done
);
type Output = { output: string; receipts: WorkflowStepReceipt[] };

let cachedKey: { file: string; bytes: Buffer } | undefined;

/** A hard link publishes only a complete key, including on concurrent first calls. */
function readKey(create: boolean): Buffer | undefined {
  const file = path.join(os.homedir(), '.squadron', 'workflow-receipt.key');
  if (cachedKey?.file === file) return cachedKey.bytes;
  try {
    const bytes = fs.readFileSync(file);
    if (bytes.length !== 32) return undefined;
    cachedKey = { file, bytes };
    return bytes;
  } catch (err) {
    if (!create || (err as NodeJS.ErrnoException).code !== 'ENOENT') return undefined;
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 });
      fs.linkSync(temporary, file);
    } catch {
      // Another process may have published it or the state directory may be unavailable.
    } finally {
      try {
        fs.unlinkSync(temporary);
      } catch {
        // A failure to create the temporary file leaves nothing to unlink.
      }
    }
    return readKey(false);
  }
}

function signature(key: Buffer, payload: string, output: string): Buffer {
  return crypto.createHmac('sha256', key).update(payload).update('\n').update(output).digest();
}

export function stampOutput(out: string, stamp: StepStamp | undefined): string {
  if (!stamp) return out;
  const canonical = out.replaceAll('\r\n', '\n');
  const payload = JSON.stringify({ ...stamp, outputLength: canonical.length });
  if (
    payload.length > MAX_RECEIPT ||
    canonical.length + PREFIX.length + payload.length + 68 > MAX_OUTPUT
  ) {
    return out;
  }
  const key = readKey(true);
  if (!key) return out;
  const proof = signature(key, payload, canonical).toString('hex');
  return `${out}\n\n${PREFIX}${payload} ${proof}]`;
}

/** A shell result may contain several Squadron calls and unrelated stdout. */
export function readStepReceipts(text: string, session?: string): Output | undefined {
  if (text.length > MAX_OUTPUT || !text.includes(PREFIX)) return undefined;
  const key = readKey(false);
  if (!key) return undefined;
  const normalized = text.replaceAll('\r\n', '\n');
  const receipts: WorkflowStepReceipt[] = [];
  const ordinary: string[] = [];
  let offset = 0;
  const frames = /\n\n\[squadron-workflow-event:v1 ([^\n]{1,4096}) ([a-f0-9]{64})\](?=\n|$)/g;
  for (const match of normalized.matchAll(frames)) {
    const [, payload, hex] = match;
    if (!payload || !hex) continue;
    const fields = decoded(payload);
    if (!fields || (session !== undefined && fields.session !== session)) continue;
    const length = fields.outputLength;
    if (!positiveInteger(length) || length > match.index - offset) continue;
    const start = match.index - length;
    const output = normalized.slice(start, match.index);
    if (!crypto.timingSafeEqual(signature(key, payload, output), Buffer.from(hex, 'hex'))) continue;
    const receipt = stepReceipt(fields, output);
    if (!receipt) continue;
    if (receipt.kind === 'done') ordinary.push(normalized.slice(offset, match.index));
    else ordinary.push(normalized.slice(offset, start));
    receipts.push(receipt);
    offset = match.index + match[0].length;
  }
  if (!receipts.length) return undefined;
  ordinary.push(normalized.slice(offset));
  return { output: ordinary.join('').trim(), receipts };
}

function decoded(payload: string): Record<string, unknown> | undefined {
  try {
    const fields: unknown = JSON.parse(payload);
    return fields && typeof fields === 'object' ? (fields as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function stepReceipt(
  fields: Record<string, unknown>,
  output: string
): WorkflowStepReceipt | undefined {
  const { kind, run, id, label, position, total, promptLength, note } = fields;
  if (typeof run !== 'string' || !run || typeof id !== 'string' || !id) return undefined;
  if (kind === 'done' && (note === undefined || typeof note === 'string')) {
    return { kind, run, id, ...(note ? { note } : {}) };
  }
  if (
    kind !== 'step' ||
    typeof label !== 'string' ||
    !positiveInteger(position) ||
    !positiveInteger(total) ||
    position > total ||
    !positiveInteger(promptLength) ||
    promptLength > output.length
  )
    return undefined;
  return { kind, run, id, label, position, total, prompt: output.slice(-promptLength) };
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
