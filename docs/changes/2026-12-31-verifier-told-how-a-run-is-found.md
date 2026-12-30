# Change Proposal: tell a verifier how the engine finds a cited run

## Summary

A verifier is a worker that judges a group of candidates, which are possible defects that a review found. When a verdict rests on a run of code, the verifier cites that run. The engine then looks the run up in the record of the verifier's shell commands. With this proposal, the task of a verifier states the two rules of that lookup which it left out. They are the order of the cited lines and the name of the probe. A probe is a small program that a worker writes to test a claim. The task of a fixer, the worker that edits the code, states both rules already.

## Problem

The engine finds a cited run by two rules, which are R4 of [runs on the record](2026-10-31-runs-on-the-record.requirements.md). The cited lines must stand in the order in which the run printed them. When the verifier cites a probe, the command of the run must hold the file name of the probe.

The task of a verifier says only that the engine looks a run up by the lines it printed. A verifier can thus make a run, judge correctly from it, and cite it in a form that the engine cannot find. The engine then discards the whole answer, and a second verifier judges the group again.

Issue #185 records three such refusals in one real run. Two verifiers copied each line exactly, but they put a line for comparison after the lines that showed the defect. The output had that line first. The third verifier ran two probes in one shell loop that built their names, so the command held neither name. The second answer passed in all three groups.

## Goals

A verifier knows both rules before it runs a probe and before it cites a run.

## Non-Goals

### NG1: No change to the lookup

`findRun` in `src/review/cited-runs.ts` still finds a run by the same rules. The design of runs on the record made the same choice when fixers made this fault: the task changed, and the lookup stayed.

### NG2: No change to the words of a refusal

The refusal still does not name the line that the engine did not find. Issue #157 asks for that.

## Requirements

### R1: The task of a verifier states the order of the lines and the name of the probe

The task tells the verifier to name the file of a probe in the command that runs it. A loop or a variable must not build that name. The task also tells the verifier to copy the cited lines in the order in which the run printed them. It gives the reason: the engine finds a run only by these two things. This applies to each verifier whose task asks it to cite runs, with or without a scratch directory.

### R2: The task of a fixer does not change

The task of a fixer keeps its bytes.

## Product and technical decisions

### PD1: One constant holds the sentence for both tasks

The two tasks describe one lookup. `foundRunRule` in `src/review/tasks.ts` holds the sentence of the fixer's task, and both tasks use it. A test checks that both tasks hold the same sentence.

### PD2: The sentence is not part of the probe sentence

`probeSentence` in the same file tells a verifier how to run a probe. It has one text for a verifier with a scratch directory and one for a verifier without. `npm run replay` runs the verifiers of a recorded run again. It finds that text in the recorded prompt by its exact bytes. It replaces the text when the new verifier has another kind of scratch directory. With a changed text, a replay of an older run would not find it, and the prompt would contradict the directory that the verifier has. The new sentence thus stands before the probe sentence, and the probe sentence keeps its bytes.

### PD3: A verifier without a scratch directory gets the same sentence

Such a verifier writes no probe file, so only the order of the lines applies to it. The next sentence of its task still says to run a probe as a command and to give `probe` as null. A second text for this verifier would need a replacement in a replay too, and it would prevent no fault.

## Against the vision note

This section compares the proposal with [the vision note of 2026-12-23](../2026-12-23-vision.md).

### V1: Principle 1, evidence and not trust

The lookup is what makes a cited run evidence, and it does not become weaker. Only the instruction for the citation becomes complete.

### V2: Principle 12, a real run is the gate

The Verification section names the real run of this change. The description of the pull request gives its result and names the cases that the run did not reach.

## Risks

### RK1: A verifier can still break a rule

An instruction makes the fault less likely, but it does not prevent it. The result is then the same as before this change: the engine refuses the answer and tells the next verifier why.

## Verification

`npm run check` and `npm run verify` pass on Linux with the change. CI runs them, and the contract test of resumable runs, on Linux, macOS and Windows.

`test/review/tasks.test.ts` holds R1, R2 and PD1. It builds the task of a verifier with a scratch directory and without one, and the task of a fixer. It checks that each task holds the shared sentence one time. The test that pins the text of the fixer's paragraph did not change. `test/review/cited-runs.test.ts` holds the two rules of the lookup that the sentence states. `findRun` finds no run for lines in another order, or for a probe whose name a loop built. No test compares the words of the sentence with the lookup; `test/review/tasks.test.ts` pins those words. `test/replay/prompt.test.ts` and `test/replay/run.test.ts` pass without a change, so a replay still replaces the probe sentence (PD2).

The real run of this change is the review of its pull request with the engine of the pull request. The description of the pull request gives the result, and the cases that the run did not reach.
