import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as platform from '../platform';
import type { Executables, Search } from '../platform/executables';
import type { BinaryFound, BinaryMissing } from '../bin';

type Version = { parts: number[]; prerelease: string };
type ReadVersion = { stamp: string; at: number; version: Promise<Version | undefined> };
const versions = new WeakMap<Executables, Map<string, ReadVersion>>();

/** Installer entry points and PATH are re-read so an update can replace the winner. */
export async function codexBinary(
  env: NodeJS.ProcessEnv = process.env,
  executables: Executables = platform.executables
): Promise<BinaryFound | BinaryMissing> {
  const home = os.homedir();
  const candidates = await executables.findAll(
    {
      name: 'codex',
      installed: [
        path.join(home, '.local', 'bin', 'codex'),
        path.join(home, '.codex', 'packages', 'standalone', 'current', 'bin', 'codex'),
        ...(env.LOCALAPPDATA
          ? [path.join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex')]
          : [])
      ]
    },
    env
  );
  let newest: { binary: Extract<Search, { kind: 'found' }>; version: Version } | undefined;
  for (const binary of candidates) {
    const version = await readVersion(binary, env, executables);
    if (version && (!newest || compare(version, newest.version) > 0)) newest = { binary, version };
  }
  if (!newest) {
    return {
      ok: false,
      reason:
        'No working `codex` executable found in its installer locations or on PATH. Install or update Codex, then restart the editor if its PATH changed.'
    };
  }
  const { binary } = newest;
  return { ok: true, program: binary.program, path: binary.path, source: binary.source };
}

async function readVersion(
  binary: Extract<Search, { kind: 'found' }>,
  env: NodeJS.ProcessEnv,
  executables: Executables
): Promise<Version | undefined> {
  try {
    const file = await fs.realpath(binary.path);
    const stat = await fs.stat(file);
    const stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    let cache = versions.get(executables);
    if (!cache) {
      cache = new Map();
      versions.set(executables, cache);
    }
    const held = cache.get(file);
    // npm entry scripts can stay unchanged while their bundled native executable updates.
    if (held?.stamp === stamp && Date.now() - held.at < 30_000) return held.version;
    if (cache.size >= 32) cache.clear();
    const version = executables
      .exec(binary.program, ['--version'], {
        env,
        timeout: 2_000,
        maxBuffer: 4_096
      })
      .then(({ stdout }) => {
        const match = /^codex-cli (\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/.exec(
          stdout.trim()
        );
        if (!match) return undefined;
        const parts = match.slice(1, 4).map(Number);
        return parts.every(Number.isSafeInteger)
          ? { parts, prerelease: match[4] ?? '' }
          : undefined;
      })
      .catch(() => undefined);
    cache.set(file, { stamp, at: Date.now(), version });
    return version;
  } catch {
    return undefined;
  }
}

function compare(left: Version, right: Version): number {
  for (let index = 0; index < 3; index++) {
    const difference = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);
    if (difference) return difference;
  }
  if (!left.prerelease || !right.prerelease)
    return Number(!left.prerelease) - Number(!right.prerelease);
  const leftIds = left.prerelease.split('.');
  const rightIds = right.prerelease.split('.');
  for (const [index, leftId] of leftIds.entries()) {
    const rightId = rightIds[index];
    if (rightId === undefined) return 1;
    if (leftId === rightId) continue;
    const leftNumeric = /^\d+$/.test(leftId);
    const rightNumeric = /^\d+$/.test(rightId);
    if (leftNumeric && rightNumeric && leftId.length !== rightId.length)
      return leftId.length - rightId.length;
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftId < rightId ? -1 : 1;
  }
  return leftIds.length - rightIds.length;
}
