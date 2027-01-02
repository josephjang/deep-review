// The related trees of a replay (R21 of a review that reads related
// repositories): each of the 6 replays that sends a prompt of the run to a
// worker makes the related trees of the run under its own output
// directory, from the recorded store with no network, and gives its
// worker the section of the related repositories with the directories of
// the replay. A tree that no source gives refuses the replay with the
// identity and the commit; a clone that the configuration of this machine
// names gives it. No test uses the network: the remote is gone before the
// first replay, and its address maps to a local path.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ledgerFileName } from '../../src/checkpoint/ledger.ts';
import { assessorPromptFileName, replayAssessor, type AssessorReplayOptions } from '../../src/replay/assessor.ts';
import { promptFileName } from '../../src/replay/attempts.ts';
import { replayDecider } from '../../src/replay/decider.ts';
import { ReplayRefusedError } from '../../src/replay/errors.ts';
import { mergeRankFactsFileName, replayMergeRank, type MergeRankFacts } from '../../src/replay/merge-rank.ts';
import { promptsDirectoryName, replayCheckpointDirectoryName, replayVerifier } from '../../src/replay/run.ts';
import { replayValuer, valuerPromptFileName } from '../../src/replay/valuer.ts';
import { replayWriter, writerPromptFileName } from '../../src/replay/writer.ts';
import { storePath } from '../../src/related/store.ts';
import { treePath, treesDirectory } from '../../src/related/trees.ts';
import { acquireStartLock } from '../../src/review/lock.ts';
import { assessorAnswer } from '../helpers/fake-runtime.ts';
import { reviewScript } from '../helpers/fix-pass-fixture.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { contextConfig, guidelines, identity, policyEntry, policyRemote, relatedSandbox } from '../helpers/related-sandbox.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { git } from '../helpers/repository.ts';
import { reportText, ReviewSandbox } from '../helpers/review-sandbox.ts';

describe('the related trees of a replay', { timeout: 600_000 }, () => {
  let box: ReviewSandbox;
  let runId: string;
  let commit: string;
  let environment: NodeJS.ProcessEnv;
  /** A clone of the related repository, which only the configuration of this machine names. */
  let clone: string;
  let directories = 0;

  before(async () => {
    box = new ReviewSandbox();
    const related = relatedSandbox(box);
    commit = related.commit;
    policyRemote(box);
    box.script({ ...reviewScript, namer: { output: { entries: [policyEntry], note: '' } }, assessor: { output: assessorAnswer(['src/a.ts']) } });
    reportText(await box.review('claude', { scope: pullRequestSource(box, pullRequestGh(box)), configuration: contextConfig(box, 'claude') }, related.environment));
    runId = box.run().id;
    assert.deepEqual(box.run().review!.related!.resolved!.entries.map((entry) => [entry.place, entry.commit, entry.cause]), [[1, commit, null]]);
    rmSync(storePath(box.checkpoint.root, guidelines), { recursive: true });
    const remote = join(box.directory, 'remotes', ...identity.split('/'));
    clone = join(box.directory, 'clones', 'billing-db');
    git(box.directory, 'clone', '--quiet', '--', remote, clone);
    git(clone, 'remote', 'set-url', 'origin', `https://${identity}`);
    rmSync(join(box.directory, 'remotes'), { recursive: true, force: true });
    // The files of the operator are in the sandbox, so a configuration of the machine that runs the test is never read.
    environment = { ...baseEnvironment, ...related.environment, XDG_CONFIG_HOME: join(box.directory, 'xdg'), APPDATA: join(box.directory, 'xdg'), FAKE_SCRIPT: box.scriptFile };
  });

  after(() => {
    box.close();
  });

  const newOutput = (name: string): string => join(box.directory, `${name}-${String((directories += 1))}`);
  const common = { runtime: 'claude', executable: process.execPath, executableArgs: [fakeClaude], engine: '0.0.0-test', log: () => {} } as const;
  const assessor = (output: string): Promise<unknown> => {
    const options: AssessorReplayOptions = { ...common, checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output, rolesRoot: box.rolesRoot, samples: 1, environment, scratchRoot: box.scratchRoot };
    return replayAssessor(options);
  };
  const mergeRank = (output: string): Promise<unknown> => replayMergeRank({ ...common, checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output, rolesRoot: box.rolesRoot, printTask: true, environment });

  /** Whether `prompt` gives the related tree at the replay's directory, and the tree holds the file of the commit. */
  function assertTree(prompt: string, output: string): void {
    const directory = treePath(output, runId, 1);
    assert.ok(prompt.includes('Policy `policies/001.md` in `' + guidelines + '`'));
    assert.doesNotMatch(prompt, /\.jsonl/);
    assert.match(prompt, /^### Related repositories$/m);
    assert.ok(prompt.includes(`   Directory: ${directory}\n`), prompt);
    assert.ok(!prompt.includes(treesDirectory(box.checkpoint.root, runId)), 'no directory of the recorded checkpoint is left');
    assert.equal(readFileSync(join(directory, 'sql', 'close_month.sql'), 'utf8'), 'select close_month();\n');
    assert.equal(git(directory, 'rev-parse', 'HEAD'), commit);
  }

  it('makes the tree from the recorded store in each replay, and gives each worker the section with the directory of the replay, with nothing written to the recorded checkpoint', async () => {
    const ledger = readFileSync(join(box.checkpoint.root, ledgerFileName));
    const store = readdirSync(storePath(box.checkpoint.root, identity), { recursive: true }).sort();

    const ranked = newOutput('merge-rank');
    await mergeRank(ranked);
    assertTree(readFileSync(join(ranked, promptFileName(1)), 'utf8'), ranked);
    assert.deepEqual((JSON.parse(readFileSync(join(ranked, mergeRankFactsFileName), 'utf8')) as MergeRankFacts).sameAsRecorded, { rolePrompt: true, task: true, scopeBlock: true }, 'the directory of the related tree is a path, which does not count');

    const decider = newOutput('decider');
    await replayDecider({ ...common, checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output: decider, rolesRoot: box.rolesRoot, printTask: true, environment });
    assertTree(readFileSync(join(decider, promptFileName(1)), 'utf8'), decider);

    const writer = newOutput('writer');
    await replayWriter({ ...common, checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output: writer, rolesRoot: box.rolesRoot, printTask: true, environment });
    assertTree(readFileSync(join(writer, writerPromptFileName), 'utf8'), writer);

    const valuer = newOutput('valuer');
    await replayValuer({ ...common, checkpoint: box.checkpoint.root, run: runId, tree: box.repo, output: valuer, rolesRoot: box.rolesRoot, samples: 1, environment, scratchRoot: box.scratchRoot });
    assertTree(readFileSync(join(valuer, valuerPromptFileName), 'utf8'), valuer);

    const assessed = newOutput('assessor');
    await assessor(assessed);
    assertTree(readFileSync(join(assessed, assessorPromptFileName), 'utf8'), assessed);

    const verifier = newOutput('verifier');
    await replayVerifier({ ...common, source: box.checkpoint, runId, tree: box.repo, output: verifier, rolesRoot: box.rolesRoot, roleText: 'recorded', repeat: 1, dryRun: true, environment });
    const prompts = readdirSync(join(verifier, promptsDirectoryName));
    assert.ok(prompts.length > 0);
    for (const name of prompts) assertTree(readFileSync(join(verifier, promptsDirectoryName, name), 'utf8'), verifier);

    assert.deepEqual(readFileSync(join(box.checkpoint.root, ledgerFileName)), ledger);
    assert.deepEqual(readdirSync(storePath(box.checkpoint.root, identity), { recursive: true }).sort(), store, 'the recorded store is only read');
    assert.equal(existsSync(treesDirectory(box.checkpoint.root, runId)), false);
  });

  it('refuses a dry run of the verifiers into an output directory another replay holds, before it makes a tree or writes a prompt, and releases the directory once its trees are made', async () => {
    const output = newOutput('held');
    const dryRun = (): Promise<unknown> => replayVerifier({ ...common, source: box.checkpoint, runId, tree: box.repo, output, rolesRoot: box.rolesRoot, roleText: 'recorded', repeat: 1, dryRun: true, environment });
    const release = acquireStartLock(join(output, replayCheckpointDirectoryName));
    try {
      await assert.rejects(dryRun(), (error: unknown) => {
        assert.ok(error instanceof ReplayRefusedError, String(error));
        assert.match(error.message, /^Another replay is writing to .*; wait for it to end, or give this one another output directory$/);
        return true;
      });
      assert.equal(existsSync(treesDirectory(output, runId)), false, 'no tree is made under the replay that holds the directory');
      assert.equal(existsSync(join(output, promptsDirectoryName)), false, 'no prompt is written');
    } finally {
      release();
    }
    await dryRun();
    for (const name of readdirSync(join(output, promptsDirectoryName))) assertTree(readFileSync(join(output, promptsDirectoryName, name), 'utf8'), output);
    acquireStartLock(join(output, replayCheckpointDirectoryName))();
  });

  it('refuses with the identity and the commit when no source gives the commit, and takes it from a clone that the configuration of this machine names', async () => {
    rmSync(storePath(box.checkpoint.root, identity), { recursive: true, force: true });
    // The assessor's replay takes the places from the recorded prompt, and merge-rank's from the fold.
    for (const replay of [assessor, mergeRank]) {
      await assert.rejects(replay(newOutput('refused')), (error: unknown) => {
        assert.ok(error instanceof ReplayRefusedError, String(error));
        assert.match(error.message, new RegExp(`^The replay cannot make the related tree of ${identity.replaceAll('.', '\\.')} at ${commit}: `));
        return true;
      });
    }
    const operator = join(box.directory, 'xdg', 'deep-review');
    mkdirSync(operator, { recursive: true });
    writeFileSync(join(operator, 'config.toml'), `schema = 1\n\n[related]\nclones = [${JSON.stringify(clone)}]\n`);
    for (const [replay, promptFile] of [[assessor, assessorPromptFileName], [mergeRank, promptFileName(1)]] as const) {
      const output = newOutput('clone');
      await replay(output);
      assertTree(readFileSync(join(output, promptFile), 'utf8'), output);
    }
  });
});
