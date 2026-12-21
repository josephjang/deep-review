// A run with an owner list on the fakes (R4 to R12 of the related
// repositories of a listed owner): a run of a pull request that asks GitHub
// for the visibility of each repository and for each commit, with a `gh`
// that a script replaces, a run of no pull request that asks nothing, the
// token of the command, and a resumed run on a machine with no `gh`. No
// test uses the network.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { operatorConfigPath } from '../../src/config/files.ts';
import type { Gh } from '../../src/github/gh.ts';
import { main } from '../../src/command.ts';
import { briefJson } from '../../src/review/brief-json.ts';
import { briefChatForm, briefMarkdown, briefOf } from '../../src/review/brief.ts';
import type { ReviewOptions } from '../../src/review/controller.ts';
import { ghTokenVariables } from '../../src/github/gh.ts';
import { baseEnvironment, fakeClaude } from '../helpers/launcher.ts';
import { fakeGh, fakeGhCalls, fakeGhTokens, type FakeGhStep } from '../helpers/fake-gh.ts';
import type { Script } from '../helpers/fake-runtime.ts';
import { inProcessRunProcess } from '../helpers/in-process-runner.ts';
import { formOf } from '../helpers/pull-request-review.ts';
import { writeRemotesConfig } from '../helpers/related.ts';
import { pullRequestGh, pullRequestSource } from '../helpers/replay-pull-request.ts';
import { commitAll, createRepository, git, write } from '../helpers/repository.ts';
import { appending, cliEntry, reportText, ReviewSandbox, sandboxConcurrency } from '../helpers/review-sandbox.ts';

const reviewed = 'github.com/acme/widgets';
const quote = 'Port the parser';
type Named = { readonly repository: string; readonly revision?: { readonly kind: string; readonly name: string } };

/** A sandbox whose base records an owner list in the file of the repository, and nothing in the permitted list, with a remote for each of `repositories`; the commit of each remote. */
function ownersSandbox(t: TestContext, repositories: readonly string[], owners: readonly string[] = ['github.com/acme', 'github.com/shop']): { readonly box: ReviewSandbox; readonly environment: Record<string, string>; readonly commits: ReadonlyMap<string, string>; readonly change: string } {
  const box = ReviewSandbox.forTest(t);
  const change = git(box.repo, 'rev-parse', 'HEAD');
  git(box.repo, 'reset', '-q', '--hard', 'HEAD~1');
  write(box.repo, '.deep-review/config.toml', `schema = 1\n\n[related]\nowners = ${JSON.stringify(owners)}\n`);
  commitAll(box.repo, 'Read the repositories of 2 owners beside a change');
  git(box.repo, 'cherry-pick', '-n', change);
  const head = commitAll(box.repo, `${quote} of the shared library`);
  const remotes = join(box.directory, 'remotes');
  const commits = new Map(repositories.map((repository) => {
    const remote = createRepository(join(remotes, ...repository.split('/')));
    write(remote, 'parser.ts', `export const from = ${JSON.stringify(repository)};\n`);
    return [repository, commitAll(remote, 'the parser')];
  }));
  return { box, environment: { GIT_CONFIG_GLOBAL: writeRemotesConfig(box.directory, remotes, ['github.com', 'git.example.com']), GIT_CONFIG_NOSYSTEM: '1' }, commits, change: head };
}

/** The answer of the namer: each repository, from the message of the commit under review. */
const namerOf = (change: string, ...entries: readonly Named[]): Script => ({
  namer: { output: { entries: entries.map(({ repository, revision = null }) => ({ repository, revision, reason: 'The change ports code of it.', source: { kind: 'commit', commit: change.slice(0, 12), path: null, quote } })), note: '' } },
});

const visible = (repository: string, visibility: string, name = repository): FakeGhStep => ({ endpoint: `repos/${repository}`, pages: [{ body: { full_name: name, visibility } }] });
const absent = (endpoint: string): FakeGhStep => ({ endpoint, pages: [{ status: 404, body: { message: 'Not Found' } }] });
const holds = (repository: string, commit: string): FakeGhStep => ({ endpoint: `repos/${repository}/git/commits/${commit}`, pages: [{ body: { sha: commit } }] });

/** The column "Permitted by" of each related tree in a report, the column before the last. */
const permittedColumn = (report: string): string[] => report.split('\n').filter((line) => /^\| [^|]+ \| [0-9a-f]{12} \|/.test(line)).map((line) => line.split(' | ').at(-2)!);

/** The endpoints that `gh` was asked for after the 4 calls of the capture. */
const asked = (gh: Gh): string[] => fakeGhCalls(gh.environment!.FAKE_GH_SCRIPT!).slice(4).map((call) => call.args.at(-1)!);

describe('a run with an owner list', { timeout: 600_000, concurrency: sandboxConcurrency }, () => {
  it('reads the repositories that each reader of the pull request can read, and says of each other one only that code did not confirm it', async (t) => {
    const { box, environment, commits, change } = ownersSandbox(t, ['github.com/shop/api', 'github.com/shop/secret', reviewed, 'github.com/shop/old']);
    const api = commits.get('github.com/shop/api')!;
    const own = commits.get(reviewed)!;
    const old = commits.get('github.com/shop/old')!;
    const gh = pullRequestGh(box, [
      visible('shop/api', 'public'), visible('shop/secret', 'private'), absent('repos/shop/gone'), visible('shop/moved', 'public', 'elsewhere/moved'), visible('shop/old', 'public'),
      holds('shop/api', api), holds('acme/widgets', own), absent(`repos/shop/old/git/commits/${old}`),
    ]);
    box.script(namerOf(change, { repository: 'github.com/shop/api' }, { repository: 'github.com/shop/secret' }, { repository: 'github.com/shop/gone' }, { repository: 'github.com/shop/moved' }, { repository: reviewed }, { repository: 'github.com/shop/old' }));
    const report = reportText(await box.review('claude', { scope: pullRequestSource(box, gh), github: () => gh }, environment));
    const state = box.run();
    const related = state.review!.related!;
    assert.deepEqual(related.named!.entries.map((entry) => entry.state), ['accepted', 'not-confirmed', 'not-confirmed', 'not-confirmed', 'accepted', 'accepted']);
    assert.deepEqual(related.resolved!.entries.map(({ place, commit, cause }) => [place, commit, cause]), [[1, api, null], [5, own, null], [6, null, 'commit-not-confirmed']]);
    assert.deepEqual(related.readers!.repositories.map(({ repository, visibility }) => [repository, visibility]), [['github.com/shop/api', 'public'], ['github.com/shop/secret', 'private'], ['github.com/shop/gone', null], ['github.com/shop/moved', null], ['github.com/shop/old', 'public']]);
    // One call for each repository, none for the one under review, and then one for each commit.
    assert.deepEqual(asked(gh), ['repos/shop/api', 'repos/shop/secret', 'repos/shop/gone', 'repos/shop/moved', 'repos/shop/old', `repos/shop/api/git/commits/${api}`, `repos/acme/widgets/git/commits/${own}`, `repos/shop/old/git/commits/${old}`]);
    // The answer of the namer is on the record before code asks GitHub, and what GitHub answered before code finds a commit (R9).
    const events = box.checkpoint.ledger.events(state.id).filter((event) => event.kind.startsWith('related.')).map((event) => `${event.kind}@${String(event.version)}`);
    assert.deepEqual(events.slice(0, 3), ['related.named@3', 'related.readers@1', 'related.resolved@2']);
    const answered = JSON.parse(box.checkpoint.ledger.events(state.id).find((event) => event.kind === 'related.named')!.payload) as { entries: { state: string }[] };
    assert.deepEqual(answered.entries.map((entry) => entry.state), ['waits', 'waits', 'waits', 'waits', 'waits', 'waits']);

    // The log says one line for each entry that waited, with neither a visibility nor what GitHub answered (R11, TD6).
    const confirmed = 'code confirmed that each reader of the review can read the repository';
    const refused = 'code did not confirm that each reader of the review can read the repository';
    assert.deepEqual(box.logs.filter((line) => /^phase related: entry \d: (?!commit-not-confirmed)/.test(line)), [`phase related: entry 1: ${confirmed}`, `phase related: entry 2: ${refused}`, `phase related: entry 3: ${refused}`, `phase related: entry 4: ${refused}`, 'phase related: entry 5: accepted', `phase related: entry 6: ${confirmed}`]);

    // Each surface: the log, the report, the 2 forms of the brief, the review in each language and the prompt of each worker.
    const brief = briefOf(state);
    const surfaces: Record<string, string> = { log: box.logs.join('\n'), report, brief: briefMarkdown(brief).join('\n'), chat: briefChatForm(brief).join('\n') };
    for (const language of ['en', 'ko']) {
      const configuration = state.review!.configuration;
      const settings = { ...configuration.settings!, values: { ...configuration.settings!.values, 'review.language': language } };
      surfaces[`review ${language}`] = formOf({ ...state, review: { ...state.review!, configuration: { ...configuration, settings: settings as never } } }, null).body;
    }
    for (const { launch } of Object.values(state.workers)) surfaces[launch.label!] = box.checkpoint.evidence.read(launch.prompt).toString('utf8');
    assert.ok(Object.keys(surfaces).some((name) => name.startsWith('writer ')) && Object.keys(surfaces).some((name) => name.startsWith('triage ')), Object.keys(surfaces).join(', '));
    const hidden = related.readers!.repositories.flatMap(({ detail }) => (detail === null ? [] : [detail]));
    assert.equal(hidden.length, 2);
    const refusedNames = ['secret', 'gone', 'moved'];
    for (const [name, text] of Object.entries(surfaces)) {
      const lines = text.split('\n').filter((line) => refusedNames.some((repository) => line.includes(`shop/${repository}`)));
      for (const line of lines) assert.doesNotMatch(line, /\bprivate\b|\bpublic\b|\binternal\b|visibility|elsewhere/i, `${name}: ${line}`);
      assert.ok(!text.includes('elsewhere/moved'), `${name} names the new place of a moved repository`);
      assert.ok(!text.includes(hidden[1]!), `${name} gives the detail of a call for a visibility`);
      // A private repository, a name with no repository and a moved one have the same words, so no reader learns which one exists.
      const [secret, gone, moved] = refusedNames.map((repository) => text.split('\n').filter((line) => line.includes(`shop/${repository}`)).map((line) => line.replaceAll(new RegExp(`shop/(?:${refusedNames.join('|')})`, 'g'), 'shop/x').replaceAll(/entry \d/g, 'entry n')));
      assert.deepEqual(gone, secret, name);
      assert.deepEqual(moved, secret, name);
    }
    for (const name of ['report', 'brief', 'review en', 'review ko']) assert.ok(surfaces[name]!.includes('github.com/shop/secret'), `${name} names the gap`);
    // The report and the review say what permitted each tree: the list and the visibility, or that it is the repository under review (R10).
    assert.deepEqual(permittedColumn(report), ['the owner list, and the host gives the visibility `public`', 'the owner list, and it is the repository under review']);
    assert.match(surfaces['review en']!, /\(the settings permit its owner, and GitHub says that it is `public`\), .*\(it is the repository of this pull request\)/);
    assert.match(surfaces['review ko']!, /이 저장소는 `public`임\), .*\(이 풀 리퀘스트의 저장소\)/);
    // The JSON form gives each visibility as recorded, for a program on the machine of the operator.
    const json = briefJson(brief, { copy: null, record: 'r', repository: 'r', store: 's', continueCommand: null }, [], related).related!;
    assert.deepEqual(json.repositories, related.readers!.repositories);
    assert.deepEqual(json.trees.map((tree) => [tree.repository, tree.permittedBy]), [['github.com/shop/api', 'owner'], [reviewed, 'owner']]);
  });

  it('gives gh the token of the command, and gives it to no worker', async (t) => {
    const { box, environment, commits, change } = ownersSandbox(t, ['github.com/shop/api']);
    const tokens = Object.fromEntries(ghTokenVariables.map((name, index) => [name, `gh-token-${String(index)}`]));
    const steps = [visible('shop/api', 'public'), holds('shop/api', commits.get('github.com/shop/api')!)];
    const gh = pullRequestGh(box, steps);
    const script = gh.environment!.FAKE_GH_SCRIPT!;
    box.script(namerOf(change, { repository: 'github.com/shop/api' }));
    // The command itself: gh as the operator's file names it, with the environment of the command.
    const record = join(box.directory, 'record.json');
    const commandEnvironment: NodeJS.ProcessEnv = { ...baseEnvironment, ...environment, ...tokens, XDG_CONFIG_HOME: join(box.home, '.config'), APPDATA: join(box.home, 'appdata'), FAKE_SCRIPT: box.scriptFile, FAKE_CHECKS: box.checksFile, FAKE_GH_SCRIPT: script, FAKE_RECORD: record, FAKE_RECORD_ROLE: 'namer' };
    const operator = operatorConfigPath(commandEnvironment, process.platform)!;
    mkdirSync(dirname(operator), { recursive: true });
    writeFileSync(operator, `schema = 1\ngithub.executable = ${JSON.stringify(process.execPath)}\ngithub.args = [${JSON.stringify(fakeGh)}]\n`);
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(['review', '--runtime', 'claude', '--executable', process.execPath, '--executable-arg', fakeClaude, '--roles', box.rolesRoot, '--pr', '42'], { stdout: (text) => out.push(text), stderr: (text) => err.push(text), environment: commandEnvironment, cwd: box.repo, engineEntry: cliEntry });
    assert.equal(code, 0, err.join(''));
    assert.deepEqual(asked(gh), ['repos/shop/api', `repos/shop/api/git/commits/${commits.get('github.com/shop/api')!}`]);
    assert.deepEqual([...new Set(fakeGhTokens(script))], [tokens.GH_TOKEN], 'each call of gh has the token of the command');
    const seen = (JSON.parse(readFileSync(record, 'utf8')) as { environment: Record<string, string> }).environment;
    assert.deepEqual(Object.keys(seen).filter((name) => name in tokens), [], 'the namer has none');
    assert.deepEqual(box.run().review!.related!.resolved!.entries.map((entry) => entry.cause), [null]);
  });

  it('starts no worker of the run with a token for gh, while each call of gh has it', async (t) => {
    const { box, environment, commits, change } = ownersSandbox(t, ['github.com/shop/api']);
    const tokens = Object.fromEntries(ghTokenVariables.map((name) => [name, 'gh-token']));
    const gh = pullRequestGh(box, [visible('shop/api', 'public'), holds('shop/api', commits.get('github.com/shop/api')!)]);
    box.script(namerOf(change, { repository: 'github.com/shop/api' }));
    const started: (NodeJS.ProcessEnv | undefined)[] = [];
    const runProcess: NonNullable<ReviewOptions['runProcess']> = (request) => {
      started.push(request.environment);
      return inProcessRunProcess(request);
    };
    reportText(await box.review('claude', { scope: pullRequestSource(box, gh), github: () => ({ ...gh, environment: { ...gh.environment, ...tokens } }), runProcess }, { ...environment, ...tokens }));
    assert.ok(started.length > 10, `the run started ${String(started.length)} processes`);
    for (const given of started) assert.deepEqual(Object.keys(given ?? { GH_TOKEN: 'the environment of the engine' }).filter((name) => name in tokens), []);
    assert.deepEqual(fakeGhTokens(gh.environment!.FAKE_GH_SCRIPT!).slice(4), ['gh-token', 'gh-token']);
  });

  it('continues on a machine with no gh after a stop between the 2 events, and asks GitHub nothing for an entry that it needs no answer for', async (t) => {
    const { box, environment, commits, change } = ownersSandbox(t, ['github.com/shop/api', reviewed]);
    const gh = pullRequestGh(box, [visible('shop/api', 'public')]);
    box.script(namerOf(change, { repository: 'github.com/shop/api' }, { repository: reviewed }));
    const stopped = appending(box.checkpoint, (events) => {
      if (events.some((event) => event.kind === 'related.readers')) throw new Error('stop before the readers are recorded');
    });
    const scope = pullRequestSource(box, gh);
    await assert.rejects(box.review('claude', { scope, github: () => gh, checkpoint: stopped }, environment), /stop before the readers are recorded/);
    assert.deepEqual(box.run().review!.related!.named!.entries.map((entry) => entry.state), ['waits', 'waits']);
    box.logs.length = 0;
    const report = reportText(await box.review('claude', { scope, github: () => {
      throw new Error('gh was not found on PATH');
    } }, environment));
    const related = box.run().review!.related!;
    assert.deepEqual(related.readers, { repositories: [{ repository: 'github.com/shop/api', visibility: null, detail: 'gh was not found on PATH' }], entries: [{ place: 1, state: 'not-confirmed' }, { place: 2, state: 'accepted' }] });
    assert.deepEqual(related.resolved!.entries.map(({ place, cause, detail }) => [place, cause, detail]), [[2, 'commit-not-confirmed', 'gh was not found on PATH']]);
    assert.ok(commits.has(reviewed));
    assert.match(report, /github\.com\/shop\/api \(its owner is in the owner list, and code did not confirm that each reader of the review can read it\)/);
    assert.equal(Object.values(box.run().workers).filter((worker) => worker.launch.label === 'namer related:related').length, 1, 'the resumed run keeps the answer of the namer');
  });

  it('reads each repository of a listed owner in a run of no pull request, on each host, and asks GitHub nothing', async (t) => {
    const { box, environment, commits, change } = ownersSandbox(t, ['github.com/shop/secret', 'git.example.com/team/lib'], ['github.com/shop', 'git.example.com/team']);
    box.script(namerOf(change, { repository: 'github.com/shop/secret' }, { repository: 'git.example.com/team/lib' }, { repository: 'github.com/other/lib' }));
    const report = reportText(await box.review('claude', { github: () => assert.fail('a run of no pull request makes no gh') }, environment));
    const related = box.run().review!.related!;
    assert.deepEqual(related.named!.entries.map((entry) => entry.state), ['accepted', 'accepted', 'outside-list']);
    assert.equal(related.readers, null);
    assert.deepEqual(related.resolved!.entries.map(({ commit, cause }) => [commit, cause]), [[commits.get('github.com/shop/secret'), null], [commits.get('git.example.com/team/lib'), null]]);
    assert.deepEqual(permittedColumn(report), Array.from({ length: 2 }, () => 'the owner list, and the run has no pull request, so the operator is its reader'));
  });

  it('asks GitHub nothing in a run of a pull request whose permitted list permits each entry', async (t) => {
    const { box, environment, change } = ownersSandbox(t, ['github.com/shop/api']);
    git(box.repo, 'reset', '-q', '--hard', 'HEAD~1');
    write(box.repo, '.deep-review/config.toml', 'schema = 1\n\n[related]\nowners = ["github.com/shop"]\nrepositories = ["github.com/shop/api"]\n');
    commitAll(box.repo, 'Name the repository in the permitted list too');
    git(box.repo, 'cherry-pick', change);
    const head = git(box.repo, 'rev-parse', 'HEAD');
    const gh = pullRequestGh(box);
    box.script(namerOf(head, { repository: 'github.com/shop/api' }));
    reportText(await box.review('claude', { scope: pullRequestSource(box, gh), github: () => assert.fail('no entry needs an answer of GitHub') }, environment));
    const related = box.run().review!.related!;
    assert.deepEqual([related.named!.entries.map((entry) => entry.state), related.readers, related.resolved!.entries.map((entry) => entry.cause)], [['accepted'], null, [null]]);
  });
});
