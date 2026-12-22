import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import * as bin from '../../core/codex/binary';
import * as platform from '../../core/platform';
import * as darwin from '../../core/platform/executables/darwin';
import * as win32 from '../../core/platform/executables/win32';
import { disposeHome, tempHome, testPlatform } from '../home';

let home: string;
let probes = 0;
const versionEffects = {
  ...platform.executableEffects,
  execFile: async (file: string, args: readonly string[]) => {
    probes += 1;
    const target = args[0]?.endsWith('.js') ? args[0] : file;
    const stdout = await fs.readFile(target, 'utf8');
    if (stdout === 'broken') throw new Error('Cannot run this installation');
    return { stdout, stderr: '' };
  }
};
const executables = darwin.executables(versionEffects);

async function install(relative: string, version: string, name = 'codex'): Promise<string> {
  const file = path.join(home, relative, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, version, { mode: 0o755 });
  return file;
}

before(async () => {
  home = await tempHome();
});
after(async () => disposeHome(home));
beforeEach(async () => {
  probes = 0;
  for (const relative of ['.local', '.codex', 'new', 'old', 'AppData']) {
    await fs.rm(path.join(home, relative), { recursive: true, force: true });
  }
});

describe('automatic Codex version selection', () => {
  for (const nativeVersion of ['broken', 'codex-cli 0.163.0']) {
    it(
      `selects a newer shim beside an ${nativeVersion === 'broken' ? 'unusable' : 'older'} Windows executable`,
      { skip: testPlatform() !== 'win32' && 'posix: Windows executable suffix composition' },
      async () => {
        await install('.local/bin', nativeVersion, 'codex.exe');
        await install('.local/bin', '', 'node.exe');
        const newest = await install('.local/bin', 'codex-cli 0.177.4', 'codex.js');
        await install('.local/bin', '@"%~dp0\\node.exe" "%~dp0\\codex.js" %*\r\n', 'codex.cmd');
        const found = await bin.codexBinary({ PATH: '' }, win32.executables(versionEffects));
        assert.equal(found.ok && found.path, newest);
      }
    );
  }
  it('falls back to the installed version when no newer executable exists', async () => {
    const installed = await install('.local/bin', 'codex-cli 0.163.0');
    const found = await bin.codexBinary({ PATH: '' }, executables);
    assert.equal(found.ok && found.path, installed);
  });

  it('chooses a newer PATH installation over an older installer executable', async () => {
    await install('.local/bin', 'codex-cli 0.99.0');
    const newest = await install('new', 'codex-cli 0.177.4');
    const found = await bin.codexBinary({ PATH: path.dirname(newest) }, executables);
    assert.equal(found.ok && found.path, newest);
  });

  it('finds the current standalone installation without PATH or a saved setting', async () => {
    const newest = await install('.codex/packages/standalone/current/bin', 'codex-cli 0.177.4');
    const found = await bin.codexBinary({ PATH: '' }, executables);
    assert.equal(found.ok && found.path, newest);
  });

  it('checks past the first PATH match and skips a broken newer installation', async () => {
    const old = await install('old', 'codex-cli 0.163.0');
    const newest = await install('new', 'codex-cli 0.177.4');
    const env = { PATH: [path.dirname(old), path.dirname(newest)].join(path.delimiter) };
    let found = await bin.codexBinary(env, executables);
    assert.equal(found.ok && found.path, newest);
    await fs.writeFile(newest, 'broken');
    found = await bin.codexBinary(env, executables);
    assert.equal(found.ok && found.path, old);
  });

  it('reuses unchanged version reads and notices an executable update', async () => {
    const current = await install('.local/bin', 'codex-cli 0.163.0');
    const newer = await install('new', 'codex-cli 0.177.4');
    const env = { PATH: path.dirname(newer) };
    await bin.codexBinary(env, executables);
    assert.ok(probes > 0);
    const checked = probes;
    await bin.codexBinary(env, executables);
    assert.equal(probes, checked);
    await fs.writeFile(current, 'codex-cli 1.0.0');
    const found = await bin.codexBinary(env, executables);
    assert.equal(found.ok && found.path, current);
  });

  it('prefers a stable release to its prerelease and compares versions numerically', async () => {
    await install('.local/bin', 'codex-cli 0.99.0');
    await install('.codex/packages/standalone/current/bin', 'codex-cli 0.177.4-alpha.2');
    const stable = await install('new', 'codex-cli 0.177.4');
    const found = await bin.codexBinary({ PATH: path.dirname(stable) }, executables);
    assert.equal(found.ok && found.path, stable);
  });

  it('ranks prerelease identifiers according to SemVer and accepts build metadata', async () => {
    await install('.local/bin', 'codex-cli 0.177.4-beta.10');
    const newer = await install('new', 'codex-cli 0.177.4-beta.1x+build.2');
    const found = await bin.codexBinary({ PATH: path.dirname(newer) }, executables);
    assert.equal(found.ok && found.path, newer);
  });

  it('reports a missing CLI without directing the reader to a path override', async () => {
    const found = await bin.codexBinary({ PATH: '' }, executables);
    assert.equal(found.ok, false);
    assert.match(found.ok ? '' : found.reason, /Install or update Codex/);
    assert.doesNotMatch(found.ok ? '' : found.reason, /codexPath|settings/);
  });

  it('uses this host installer entry point with no PATH lookup', async () => {
    const windows = testPlatform() === 'win32';
    const relative = windows ? 'AppData/Local/Programs/OpenAI/Codex/bin' : '.local/bin';
    const file = await install(relative, 'codex-cli 0.177.4', windows ? 'codex.exe' : 'codex');
    const native = (windows ? win32 : darwin).executables({
      ...platform.executableEffects,
      execFile: async (file) => ({ stdout: await fs.readFile(file, 'utf8'), stderr: '' })
    });
    const found = await bin.codexBinary(
      { PATH: '', LOCALAPPDATA: path.join(home, 'AppData', 'Local') },
      native
    );
    assert.equal(found.ok && found.path, file);
  });
});
