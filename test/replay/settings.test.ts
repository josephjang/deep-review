import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunState } from '../../src/checkpoint/fold.ts';
import { replaySettings } from '../../src/replay/settings.ts';
import { readPolicy, resolvePolicy } from '../../src/review/policy.ts';
import { assembleRoles, repositoryRolesRoot } from '../../src/roles/assemble.ts';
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
});
