/**
 * What a replayed worker is launched with. The replays of the verifiers,
 * merge-rank, the decider, the writer and the assessor take it here, so
 * each answers the same way where a setting comes from. The valuer's replay
 * does not: it always runs with the policy of the roles it is given.
 */
import type { Effort, WorkerLaunch } from '../checkpoint/events.ts';
import type { RunState } from '../checkpoint/fold.ts';
import { pinnedRole, type ResolvedPolicy } from '../review/policy.ts';
import type { ReviewRole } from '../review/vocabulary.ts';
import type { RuntimeAdapter } from '../runtime/adapter.ts';
import type { PinnedRuntimeOptions } from '../runtime/runtimes.ts';
import { ReplayRefusedError } from './errors.ts';

/** The settings of a replayed worker, and whether the recorded launch or the role policy gives those that the operator did not name. */
export interface ReplaySettings {
  readonly from: 'recorded' | 'policy';
  readonly model: string;
  readonly effort: Effort;
  readonly timeoutMs: number;
  readonly budgetUsd: number | null;
  readonly pinned: PinnedRuntimeOptions;
}

/**
 * The settings a replayed worker of `role` runs with. On the runtime that
 * the recorded worker ran on, they are what its launch recorded, so the
 * replay differs from the record in nothing that it does not say. On
 * another runtime, and for a run that recorded no launch of the role, they
 * are the role policy's for the runtime. A model or an effort that the
 * operator names replaces that one setting in either case.
 */
export function replaySettings({ resolved, role, adapter, state, recorded, model, effort: named }: {
  readonly resolved: ResolvedPolicy;
  readonly role: ReviewRole;
  readonly adapter: RuntimeAdapter;
  readonly state: RunState;
  readonly recorded: WorkerLaunch | null;
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
}): ReplaySettings {
  const policy = pinnedRole(resolved.roles, role);
  const launch = recorded?.runtime === adapter.name ? recorded : null;
  const source = launch ?? policy;
  const effort = named ?? source.effort;
  const levels = adapter.capabilities.effortLevels;
  if (!levels.includes(effort)) throw new ReplayRefusedError(`Runtime ${adapter.name} has no effort ${effort}${named === undefined ? `, at which the run's ${role} ran` : ''}; it has ${levels.join(', ')}`);
  const codex = (launch === null ? null : state.review?.configuration.codex) ?? resolved.codex;
  return {
    from: launch === null ? 'policy' : 'recorded',
    model: model ?? source.model,
    effort,
    timeoutMs: source.timeoutMs,
    budgetUsd: adapter.capabilities.budgetCap ? source.budgetUsd ?? policy.budgetUsd : null,
    pinned: codex === null ? {} : { codex },
  };
}
