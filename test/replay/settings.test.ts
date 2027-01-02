import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Effort } from '../../src/checkpoint/events.ts';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { replayedRole, replaySettings } from '../../src/replay/settings.ts';
import { readPolicy, resolvePolicy } from '../../src/review/policy.ts';
import { assembleRoles, fragmentsDirectoryName, manifestFileName, repositoryRolesRoot } from '../../src/roles/assemble.ts';
import { defaultRuntimes } from '../../src/runtime/runtimes.ts';

describe('replaySettings', () => {
  const root = repositoryRolesRoot();
  const adapter = defaultRuntimes().get('claude');
  const resolved = resolvePolicy(readPolicy(root), assembleRoles(root), adapter, {}, 'linux');
  /** The `tools.path` side of a record of settings. */
  const recorded = (directories: readonly string[]) => ({ values: { 'tools.path': directories }, layers: { 'tools.path': 'clone' } });
  const toolsPathOf = (review: unknown): readonly string[] => replaySettings({ resolved, role: 'assessor', adapter, state: { review } as RunState, recorded: null }).toolsPath;

  it('takes the directories of tools.path that the run started with, not those that a continuation recorded for its fix pass', () => {
    assert.deepEqual(toolsPathOf({ configuration: { codex: null, settings: recorded(['/w/bin', '/opt/bin']), fixSettings: null } }), ['/w/bin', '/opt/bin']);
    assert.deepEqual(toolsPathOf({ configuration: { codex: null, settings: recorded(['/w/bin']), fixSettings: recorded(['/w/.venv/bin']) } }), ['/w/bin']);
  });

  it('has no directory for a run from before the settings, or with no configuration', () => {
    assert.deepEqual(toolsPathOf({ configuration: { codex: null, settings: null, fixSettings: null } }), []);
    assert.deepEqual(toolsPathOf(null), []);
  });

  it('gives the settings that the operator named beside the ones it applied', () => {
    const appliedOf = (named: { readonly model?: string; readonly effort?: Effort }): unknown[] => {
      const settings = replaySettings({ resolved, role: 'decider', adapter, state: { review: null } as RunState, recorded: null, ...named });
      return [settings.named, settings.model, settings.effort];
    };
    const [none, model, effort] = appliedOf({});
    assert.deepEqual(none, []);
    assert.deepEqual(appliedOf({ model: 'named-model' }), [['model'], 'named-model', effort]);
    assert.deepEqual(appliedOf({ effort: 'low' }), [['effort'], model, 'low']);
    assert.deepEqual(appliedOf({ model: 'named-model', effort: 'low' }), [['model', 'effort'], 'named-model', 'low']);
  });
});

describe('replayedRole', () => {
  const adapter = defaultRuntimes().get('claude');
  const worker = { role: 'decider', adapter, state: { review: null } as RunState, recorded: null, platform: 'linux' } as const;

  it('gives the role as the directory assembles it, with the settings of its policy and those that the operator names', () => {
    const rolesRoot = repositoryRolesRoot();
    const resolved = resolvePolicy(readPolicy(rolesRoot), assembleRoles(rolesRoot), adapter, {}, 'linux');
    const { assembled, settings } = replayedRole({ ...worker, rolesRoot, model: 'named-model' });
    assert.deepEqual(assembled, assembleRoles(rolesRoot).find((role) => role.key === 'decider'));
    assert.deepEqual(settings, replaySettings({ ...worker, resolved, model: 'named-model' }));
    assert.deepEqual([settings.from, settings.model], ['policy', 'named-model']);
  });

  it('refuses a directory that assembles no such role, before it reads the policy', () => {
    const rolesRoot = mkdtempSync(join(tmpdir(), 'deep-review-settings-'));
    try {
      cpSync(repositoryRolesRoot(), rolesRoot, { recursive: true });
      const manifestFile = join(rolesRoot, manifestFileName);
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { roles: Record<string, readonly string[]> };
      const { decider, ...others } = manifest.roles;
      writeFileSync(manifestFile, JSON.stringify({ ...manifest, roles: others }));
      for (const name of decider!) if (!Object.values(others).flat().includes(name)) rmSync(join(rolesRoot, fragmentsDirectoryName, name));
      assert.throws(() => replayedRole({ ...worker, rolesRoot }), (error: unknown) => error instanceof ReplayRefusedError && error.message === `The roles directory ${rolesRoot} assembles no decider role`);
    } finally {
      rmSync(rolesRoot, { recursive: true, force: true });
    }
  });
});
