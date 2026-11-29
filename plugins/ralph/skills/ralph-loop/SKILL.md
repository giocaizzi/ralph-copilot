---
name: ralph-loop
description: "Use when executing, resuming or coordinating an autonomous Ralph loop over PRD.md and PROGRESS.md (/ralph-loop). Reads filesystem and git state, dispatches ralph-executor subagents (in parallel for file-disjoint tasks or serially), verifies each task with ralph-reviewer, and loops until every PRD task passes."
---

# Ralph Loop

Drive an autonomous plan-execute-review loop over `PRD.md` and `PROGRESS.md` using `ralph-executor` and `ralph-reviewer` subagents until every task passes verification.

## Core Invariant

Filesystem state (`PRD.md`, `PROGRESS.md`) and `git log` are the sole source of truth — never rely on conversation memory across iterations. The coordinator orchestrates; it never writes task implementation code directly.

## Loop

1. **Read current state.** Inspect `PROGRESS.md`, `PRD.md`, and `git log -10 --oneline` to determine completed tasks, active work, and blockers.
2. **Select ready tasks.** Pick incomplete tasks whose `Dependencies` are all marked complete and verified.
3. **Dispatch `ralph-executor`.**
   - **Parallel fan-out**: when multiple ready tasks have strictly disjoint `Target Files`, dispatch one `ralph-executor` subagent per task in parallel (using isolated worktrees where the harness supports `isolation: worktree`, or file-disjoint edits in the shared checkout otherwise).
   - **Serial execution**: when ready tasks share files, touch shared state, or omit `Target Files`, dispatch one `ralph-executor` at a time.
   - Pass each executor its task ID, acceptance criteria, target files, verification commands, and any relevant notes from `PROGRESS.md`.
4. **Integrate and review.** For each executor commit (integrating worktree commits cleanly onto the working branch when fanned out):
   - Spawn `ralph-reviewer` immediately with the commit SHA, task ID, PRD acceptance criteria, verification commands, and review round (`1` or `2`).
   - A task is complete only when `ralph-reviewer` returns `PASS`.
5. **Handle the verdict.**
   - **`PASS`**: confirm `PROGRESS.md` records the task and commit SHA, then continue the loop for newly unblocked tasks. Minors are logged as follow-up notes and do not block.
   - **`FAIL` (round 1)**: re-spawn `ralph-executor` with the reviewer's `Blocker`/`Major` findings and any committed x-failing regression test(s). After the fix commit, spawn `ralph-reviewer` for round 2 (delta verification).
   - **`FAIL` (round 2 cap)**: do not start a round 3. Either split the task into smaller atomic sub-tasks in `PRD.md` and `PROGRESS.md` and resume, or stop and surface the blocking decision to the user.
6. **Final verification gate.** Once every PRD task is complete and reviewed, run the repository's full local gate (`make check` or `make check-fast` plus build/tests). Only after it passes, emit:

```text
<promise>COMPLETE</promise>
```

## Gotchas

- **Never mark a task done on an executor summary alone.** Only a `ralph-reviewer` `PASS` verdict after actively running checks counts as complete.
- **Parallel executors sharing `PROGRESS.md` cause merge conflicts.** When fanning out parallel tasks, have each executor report its summary and let the coordinator record the batch in `PROGRESS.md` after integrating commits (or resolve `PROGRESS.md` cleanly on merge).
- **Never emit `<promise>COMPLETE</promise>` early.** Subagents never emit it; only the coordinator does, after the final gate passes.
- **Stop on unsettled decisions.** If an executor or reviewer reports an unresolved product or architectural choice, pause the loop and ask the user rather than guessing.
