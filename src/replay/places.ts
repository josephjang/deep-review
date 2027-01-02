/**
 * Where a replay runs and where it writes, checked before any worker is
 * paid for, as the replays of merge-rank, the decider, the writer, the
 * assessor and the valuer take them.
 */
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RunState } from '../checkpoint/fold.ts';
import { locateCheckpoint } from '../checkpoint/locate.ts';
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

/** Refuse an output directory inside the recorded checkpoint at `root`, which a replay only reads, as the replays of merge-rank and the decider do. */
export function refuseInsideCheckpoint(root: string, output: string): void {
  if (isInside(root, output)) throw new ReplayRefusedError(`The output directory ${output} is inside the recorded checkpoint ${root}, which a replay only reads; give it an output directory outside the checkpoint`);
}
