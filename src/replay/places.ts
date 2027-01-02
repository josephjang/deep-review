/**
 * Where a replay runs, where it writes and where it reads the frozen files
 * of the run, checked before any worker is paid for. The replays of
 * merge-rank, the decider, the writer, the assessor and the valuer take
 * their tree and their output directory from here.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evidenceDirectoryName } from '../checkpoint/checkpoint.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { locateCheckpoint } from '../checkpoint/locate.ts';
import { EvidenceStore } from '../evidence/store.ts';
import { isInside } from '../paths.ts';
import { ReplayRefusedError } from './errors.ts';
import { treeDifferences } from './run.ts';

/** The tree the workers of a replay run in, and the directory it writes to. */
export interface ReplayPlaces {
  readonly tree: string;
  readonly output: string;
}

/**
 * The tree and the output directory of a replay of `state`, resolved from
 * the paths its options give. Refused, in this order: a tree that is not
 * the reviewed commit, unchanged; an output directory inside the tree; and
 * one that holds anything. `reads` ends the second refusal: who would read
 * the files there, and what to give instead.
 */
export function replayPlaces(state: RunState, options: { readonly tree: string; readonly output: string }, reads: string): ReplayPlaces {
  const tree = locateCheckpoint(options.tree).worktree;
  const differences = treeDifferences(state, tree);
  if (differences.length > 0) throw new ReplayRefusedError(`${tree} is not the tree run ${state.id} reviewed: ${differences.join('; ')}`);
  const output = resolve(options.output);
  if (isInside(tree, output)) throw new ReplayRefusedError(`The output directory ${output} is inside the tree ${tree}, ${reads}`);
  if (existsSync(output) && readdirSync(output).length > 0) throw new ReplayRefusedError(`The output directory ${output} is not empty; give each replay a directory of its own`);
  return { tree, output };
}

/** The frozen files of the recorded checkpoint at `root`, which holds the run `runId`, as the replays of merge-rank and the decider read them. A checkpoint without the directory of these files is refused. */
export function recordedEvidence(root: string, runId: string): EvidenceStore {
  const frozen = join(root, evidenceDirectoryName);
  // The store makes its directory when there is none, and a replay makes nothing in the recorded checkpoint.
  if (!existsSync(frozen)) throw new ReplayRefusedError(`${root} holds no directory ${evidenceDirectoryName}, so the files that run ${runId} froze cannot be read; give the whole checkpoint directory of the run, not its ledger alone`);
  return new EvidenceStore(frozen);
}

/** Refuse an output directory inside the recorded checkpoint at `root`, which a replay only reads, as the replays of merge-rank and the decider do. */
export function refuseInsideCheckpoint(root: string, output: string): void {
  if (isInside(root, output)) throw new ReplayRefusedError(`The output directory ${output} is inside the recorded checkpoint ${root}, which a replay only reads; give it an output directory outside the checkpoint`);
}
