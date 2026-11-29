---
name: ralph-plan
description: "Use when starting a new feature, refactor or project with the Ralph loop, or when asked to create or refine PRD.md and PROGRESS.md from requirements. Clarifies open decisions one at a time, sizes atomic tasks with testable acceptance criteria and verification commands, and initializes PRD.md and PROGRESS.md."
---

# Ralph Plan

Turn requirements into a `PRD.md` and `PROGRESS.md` pair that autonomous `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer` runs can execute without guessing.

## Workflow

1. **Inspect the repo first.** Read `AGENTS.md`, `Makefile` (or the project's task runner), existing manifests, and recent `git log -5` to adopt the repo's language, test runner, and local verification gate (`make check-fast` or `make check`).
2. **Clarify unsettled decisions one at a time.** Never invent answers for architecture, scope, interfaces, dependencies, or constraints. Ask one concrete question at a time with options and tradeoffs, and wait for the reply before drafting.
3. **Decompose into atomic tasks.** Size each task (`Task-001`, `Task-002`, ...) for 1-5 iterations: large enough to be a coherent vertical slice, small enough to implement, test, and review in one commit.
4. **Declare dependencies and target files.** For every task, list:
   - **Dependencies**: task IDs that must pass review first (`None` if independent).
   - **Target Files**: exact files or directories the task creates or modifies. Keeping independent tasks file-disjoint lets `ralph-coordinator` dispatch parallel `ralph-executor` subagents safely.
   - **Acceptance Criteria**: specific, testable outcomes (happy paths, edge cases, error handling) — never vague goals like "improve tests".
   - **Verification Commands**: exact commands that prove the task, preferring the repo's local gate (`make check-fast` where defined, else `make check`) plus targeted tests.
5. **Write `PRD.md` and `PROGRESS.md`.** Save both at the repository root using the formats below.
6. **Hand off.** Summarize the task graph (including which tasks can run in parallel) and let the user review before running `/ralph-loop` or invoking `ralph-coordinator`.

## File Formats

### `PRD.md`

```markdown
# Feature: <Name>

## Overview

<Brief goal and context.>

## Success Criteria

- [ ] All tasks pass review
- [ ] Local verification gate passes (`make check`)

## Technical Constraints

- Language / runtime: <stack>
- Verification gate: `<make check-fast | make check | test command>`

## Tasks

### Task-001: <Atomic Title>

- **Dependencies**: None
- **Target Files**: `src/module.ts`, `tests/module.test.ts`
- **Acceptance Criteria**:
  - [ ] <Specific testable behavior>
  - [ ] <Edge case or error path covered by tests>
- **Verification Commands**:
  - `make check-fast`

## Out of Scope

- <Explicitly excluded items>
```

### `PROGRESS.md`

```markdown
# Progress Log

## Completed

_None yet_

## Current Iteration

- Iteration: 0
- Working on: Not started
- Started: N/A

## Blockers

- None

## Notes

- Ralph loop initialized from `PRD.md`
```

## Gotchas

- **Overlapping `Target Files` block parallelism.** If two independent tasks touch the same registry or barrel file, split the shared wiring into a tiny follow-up task that depends on both.
- **Vague verification commands cause false passes.** Always name the exact command (`make check-fast`, `pytest tests/test_auth.py`), never "run tests".
- **Unsettled choices belong in Q&A, not in `PRD.md`.** Leaving "TBD" in acceptance criteria forces `ralph-executor` to stop mid-loop.
