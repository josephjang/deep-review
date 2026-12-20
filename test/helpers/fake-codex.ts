// A stand-in for the Codex CLI; see fake-runtime.ts for how tests steer it.
// FAKE_OUTPUT is the final message of the default successful turn, written
// to --output-last-message unless FAKE_FINAL says otherwise; FAKE_FINAL set
// to an empty string writes no final message file. A fresh thread is
// FAKE_THREAD or freshThread from fake-runtime.ts; a continuation reports
// the id it resumes. FAKE_COMMAND_OUTPUT, a byte count, adds a command to the
// default turn whose aggregated_output is that many bytes long, all on the
// one line of its item.completed event. With FAKE_SCRIPT set and a review
// worker's prompt on stdin, the scripted step decides the final message and
// the command items before it; a step with `limit` ends the turn with those
// words instead, as Codex does at a limit of the provider.
// A probe loads only fake-probe.ts; fake-runtime.ts is loaded only when the
// fake acts as a worker. Started as a script it runs in a process of its
// own; codexFake runs it on any host (fake-host.ts).
import { writeFileSync } from 'node:fs';
import type { ShellRun } from '../../src/runtime/adapter.ts';
import { processHost, type FakeHost } from './fake-host.ts';
import { printHelp, versionOutput } from './fake-probe.ts';

/** The `command_execution` items Codex prints for each shell run, started and completed; a null output or exit code is left out of the item. */
export function commandItems(runs: readonly ShellRun[]): Record<string, unknown>[] {
  return runs.flatMap((run, index) => {
    const item = { id: `item_r${String(index)}`, type: 'command_execution', command: run.command };
    return [
      { type: 'item.started', item: { ...item, aggregated_output: '', status: 'in_progress' } },
      { type: 'item.completed', item: { ...item, ...(run.output === null ? {} : { aggregated_output: run.output }), ...(run.exitCode === null ? {} : { exit_code: run.exitCode }), status: run.exitCode === 0 ? 'completed' : 'failed' } },
    ];
  });
}

/** Act as the Codex CLI on `host`, and give the exit code. */
export async function codexFake(host: FakeHost): Promise<number> {
  const argv = host.args;
  const environment = host.environment;
  if (argv[0] === '--version') {
    await host.write('stdout', `${versionOutput(host, 'codex-cli 0.147.0')}\n`);
    return 0;
  }
  if (argv[0] === '--help') {
    await printHelp(host, ['--ask-for-approval', '--config', '--model', '--sandbox']);
    return 0;
  }
  if (argv.at(-1) === '--help') {
    await printHelp(host, ['--ignore-user-config', '--strict-config', '--ignore-rules', '--skip-git-repo-check', '--config', '--model', '--json', '--output-schema', '--output-last-message']);
    return 0;
  }
  const { answer, beginScriptedStep, freshThread, option, record, scriptedStep } = await import('./fake-runtime.ts');
  const stdin = host.readStdin();
  record(host, stdin);
  const resumed = argv.includes('resume') ? argv.at(-2) : undefined;
  const thread = resumed ?? environment.FAKE_THREAD ?? freshThread;
  const finalFile = option(argv, '--output-last-message');
  // The turn's events, which start and serialize as one for every ending: an answer, or a limit of the provider.
  const stream = (commandOutput: readonly Record<string, unknown>[], ending: readonly Record<string, unknown>[]): string =>
    [{ type: 'thread.started', thread_id: thread }, { type: 'turn.started' }, ...commandOutput, ...ending]
      .map((event) => `${JSON.stringify(event)}\n`)
      .join('');
  const answered = (output: string): Record<string, unknown>[] => [
    { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: output } },
    { type: 'turn.completed', usage: { input_tokens: 11, cached_input_tokens: 0, output_tokens: 4 } },
  ];
  const scripted = scriptedStep(host, stdin);
  if (scripted === null) {
    const output = environment.FAKE_OUTPUT ?? '{"answer":"ok"}';
    const final = environment.FAKE_FINAL ?? output;
    const commandOutput = environment.FAKE_COMMAND_OUTPUT === undefined ? [] : [
      { type: 'item.started', item: { id: 'item_c', type: 'command_execution', command: 'cat big', aggregated_output: '', status: 'in_progress' } },
      { type: 'item.completed', item: { id: 'item_c', type: 'command_execution', command: 'cat big', aggregated_output: 'x'.repeat(Number(environment.FAKE_COMMAND_OUTPUT)), exit_code: 0, status: 'completed' } },
    ];
    if (final !== '' && finalFile !== undefined && environment.FAKE_HANG === undefined) writeFileSync(finalFile, final);
    return answer(host, () => stream(commandOutput, answered(output)), thread);
  }
  const exit = await beginScriptedStep(host, scripted.step, stdin);
  if (scripted.step.limit !== undefined) {
    // At a limit of the provider, Codex 0.178.0 ended the turn with an error event and turn.failed carrying the same words, wrote no final message and exited with code 1 (run 4d4382e8).
    await host.write('stdout', stream(commandItems(scripted.step.runs ?? []), [{ type: 'error', message: scripted.step.limit }, { type: 'turn.failed', error: { message: scripted.step.limit } }]));
    return scripted.step.exit ?? 1;
  }
  const output = scripted.step.malformed === true ? '"not the shape the schema describes"' : JSON.stringify(scripted.step.output);
  if (finalFile !== undefined) writeFileSync(finalFile, output);
  await host.write('stdout', stream(commandItems(scripted.step.runs ?? []), answered(output)));
  return exit;
}

if (import.meta.main) process.exitCode = await codexFake(processHost());
