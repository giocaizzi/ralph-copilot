# Architecture

How the v2.0 Ralph Loop plans, dispatches, verifies, and commits work across fresh subagent contexts. For harness packaging and delivery details, see [compatibility.md](compatibility.md).

## Core model

**Ralph Loop = Fresh context + Filesystem memory (`PRD.md` & `PROGRESS.md`) + Git versioning**

Long-lived coding sessions degrade as tool output, abandoned attempts, and unrelated file reads fill the context window. The Ralph Loop keeps every implementation and review step short and stateless by storing durable state in the repository itself:

1. **`PRD.md`** is the contract: ordered, atomic tasks with explicit file scopes, dependencies, and objective acceptance criteria.
2. **`PROGRESS.md`** is the handoff ledger: completed tasks, commit SHAs, gate results, review notes, and codebase discoveries needed by subsequent iterations.
3. **`git` history** is the checkpoint log: each task lands as a verified Conventional Commit so any failure is isolated and revertible.

## Skills and agents

The `ralph` plugin ships two skills and four agents so every harness gets both a portable command entrypoint and isolated subagent roles:

| Component | Kind | Responsibility |
|---|---|---|
| `ralph-plan` | Skill | Guides requirement discovery and writes `PRD.md` + `PROGRESS.md` (directly or by delegating to `ralph-planner`). |
| `ralph-loop` | Skill | Runs the autonomous task loop (directly or by delegating to `ralph-coordinator`). |
| `ralph-planner` | Agent | Interactive planner: clarifies ambiguity, inspects the codebase, and produces `PRD.md` + `PROGRESS.md`. |
| `ralph-coordinator` | Agent | Loop orchestrator: reads `PRD.md` + `PROGRESS.md`, computes ready tasks, dispatches `ralph-executor` and `ralph-reviewer`, tracks review rounds, and emits `<promise>COMPLETE</promise>`. |
| `ralph-executor` | Agent | Fresh-context implementer: executes one task, runs the local verification gate, updates `PROGRESS.md`, commits, and returns a concise summary. |
| `ralph-reviewer` | Agent | Independent verifier: inspects the diff against `PRD.md`, executes the verification gate itself, adds an x-failing test proof on behavioral failures, and returns `PASS` or `FAIL`. |

## `PRD.md` format

`PRD.md` lives at the workspace root (or the path agreed during planning) and defines the technical constraints, verification gate, and every atomic task. A well-formed task is small enough to complete in a single fresh context and names its target files explicitly so the coordinator can tell whether two tasks are file-disjoint.

```markdown
# Feature: Rate Limiting for acme/app

## Overview

Add configurable token-bucket rate limiting and HTTP middleware for acme/app.

## Success Criteria

- [ ] All tasks pass `ralph-reviewer` verification
- [ ] Full repository verification gate passes (`make check`)

## Technical Constraints

- Language / runtime: TypeScript / Node 22
- Verification gate: `make check-fast` (full gate: `make check`)
- Key conventions: use fake clocks in unit tests; no real sleeps

## Tasks

### Task-001: Add in-memory token bucket limiter

- **Dependencies**: None
- **Target Files**: `src/rate-limit/bucket.ts`, `tests/rate-limit/bucket.test.ts`
- **Acceptance Criteria**:
  - [ ] Enforces configurable burst and refill rate per key
  - [ ] Unit tests cover refill, burst exhaustion, and clock boundaries without real sleeps
- **Verification Commands**:
  - `make check-fast`

### Task-002: Wire rate-limit middleware into HTTP router

- **Dependencies**: Task-001
- **Target Files**: `src/http/middleware/rate-limit.ts`, `src/http/router.ts`, `tests/http/rate-limit.test.ts`
- **Acceptance Criteria**:
  - [ ] Returns HTTP `429` with `Retry-After` header when a client exceeds its quota
  - [ ] Existing routes preserve status codes when under limit
- **Verification Commands**:
  - `make check-fast`

## Architecture Notes

- Shared `TokenBucket` instance is injected into the HTTP router middleware.

## Out of Scope

- Distributed Redis-backed rate limiting
```

Key fields used by the loop:

- **Technical Constraints (`Verification gate`):** The repository gate (`make check-fast`, `make check`, `pytest`, etc.) that both `ralph-executor` and `ralph-reviewer` run.
- **Task ID (`Task-XXX`):** Referenced in `PROGRESS.md`, review feedback, and the commit subject trailer `[Task-XXX]`.
- **Dependencies:** Task IDs that must pass review before this task becomes eligible (`None` if independent).
- **Target Files:** Expected files to create or edit; governs whether tasks can run in parallel.
- **Acceptance Criteria:** Objective, testable conditions the reviewer checks against the diff and gate output.
- **Verification Commands:** Exact commands to prove the task works.

## `PROGRESS.md` format

`PROGRESS.md` is initialized by `ralph-planner` (or `/ralph-plan`) and updated after every completed task (and after review fixes). Because each subagent starts with a clean context, `PROGRESS.md` carries forward only high-signal facts:

```markdown
# Progress Log

## Completed

- [x] Task-001: Add in-memory token bucket limiter (commit: `a1b2c3d`, review: PASS round 1)

## Current Iteration

- Iteration: 2
- Working on: Task-002: Wire rate-limit middleware into HTTP router
- Started: 2026-11-29T10:15:00Z

## Blockers

- None

## Notes

- Task-001 (`a1b2c3d`): Exported `TokenBucket` from `src/rate-limit/bucket.ts` (`make check-fast` passed, 42 tests). Middleware in Task-002 can inject the shared fake clock from `tests/helpers/clock.ts`.
```

Keeping entries concise prevents `PROGRESS.md` from bloating future contexts while preserving architectural discoveries, file paths, and non-obvious constraints.

## Serial vs parallel file-disjoint dispatch

On each iteration, `ralph-coordinator` reads `PRD.md` and `PROGRESS.md` to determine the set of **ready tasks** (all dependencies completed and reviewed):

- **Serial dispatch (default when coupled):** When ready tasks share any target file, modify shared configuration or lockfiles, or depend on one another's interface choices, `ralph-coordinator` dispatches a single `ralph-executor` at a time.
- **Parallel file-disjoint dispatch:** When two or more ready tasks touch **strictly disjoint file sets** and the harness supports concurrent subagents (ideally with isolated worktrees/branches so git indexes do not collide), `ralph-coordinator` may dispatch multiple `ralph-executor` agents in parallel.
  - Each executor operates only on its assigned files.
  - Each completed task still passes through its own `ralph-reviewer` verification cycle.
  - If two tasks turn out to need the same file, the executor stops and reports the conflict rather than editing outside its assigned scope; the coordinator falls back to serial execution.

## Two-round `ralph-executor` ↔ `ralph-reviewer` verification loop

Verification is decoupled from implementation so the agent that wrote the code never grades its own homework:

1. **Execute:** `ralph-coordinator` dispatches `ralph-executor` with the task spec and relevant `PROGRESS.md` context. The executor implements the task, runs the verification gate from `PRD.md`, updates `PROGRESS.md`, commits (`<type>(<scope>): <summary> [Task-XXX]`), and returns a brief completion summary.
2. **Review (Round 1):** `ralph-coordinator` spawns `ralph-reviewer` with a fresh context containing the task's acceptance criteria and commit/diff scope.
   - `ralph-reviewer` **runs the verification gate itself** (never relying solely on the executor's report) and inspects the diff for missing acceptance criteria, regressions, edge cases, or out-of-scope edits.
   - If every check and criterion holds, `ralph-reviewer` returns `PASS`.
   - If the task fails, `ralph-reviewer` returns `FAIL` with concrete, file-and-line findings. When the failure is a behavioral bug or uncovered edge case, `ralph-reviewer` adds a minimal **failing (x-failing) test proof** that reproduces the defect so the next executor run has an unambiguous target.
3. **Fix & Re-review (Round 2):** On `FAIL`, `ralph-coordinator` dispatches a fresh `ralph-executor` with the reviewer's findings and x-failing test. The executor fixes the root cause, turns the proof test green, re-runs the verification gate, updates `PROGRESS.md`, and commits. `ralph-coordinator` then runs `ralph-reviewer` for round 2.
4. **Bounded retries (max 2 rounds):** If a task still returns `FAIL` after round 2, `ralph-coordinator` stops retrying the same spec and either:
   - **Splits the task** in `PRD.md` into smaller, clearer atomic subtasks if the failure was caused by oversized scope, or
   - **Escalates to the user** with the failing test, gate output, and reviewer findings if requirements or environment constraints are ambiguous.
5. **Completion:** When all tasks in `PRD.md` are marked complete and reviewed `PASS`, `ralph-coordinator` verifies the working tree is clean and outputs:
   ```text
   <promise>COMPLETE</promise>
   ```

## Model and effort tiering

The four agents map to distinct reasoning and speed profiles:

| Agent | Role profile | Claude model | Default effort | Rationale |
|---|---|---|---|---|
| `ralph-planner` | Reasoning / planning | `opus` | `medium` | Decomposition quality determines the reliability of the entire loop. |
| `ralph-coordinator` | Orchestration / planning | `opus` | `medium` | Schedules tasks, checks file disjointness, routes review findings, enforces retry caps. |
| `ralph-executor` | Routine implementation | `sonnet` | `medium` | Focused edits inside a well-scoped task with an explicit verification gate. |
| `ralph-reviewer` | Independent verification | `sonnet` | `medium` | Catches regressions, verifies acceptance criteria, runs the gate, and writes failing test proofs. |

Harnesses consume these tiers differently: Claude Code reads `model` and `effort` directly from `agents/<name>.md`; Codex CLI reads `model_reasoning_effort` from `.generated/codex/<name>.toml`; Copilot CLI, VS Code Copilot, opencode, pi, OMP, and Antigravity inherit the active session model (or user-configured per-agent overrides). See [compatibility.md](compatibility.md) for the exact per-harness mapping.

## Conventional Commits

Every task commit follows Conventional Commits with the task identifier appended:

```text
<type>(<scope>): <imperative summary> [Task-XXX]
```

Examples:

- `feat(rate-limit): add token bucket limiter [Task-001]`
- `fix(rate-limit): handle zero burst configuration [Task-001]`
- `test(http): add retry-after header coverage [Task-002]`

Rules:

- One coherent commit per completed task (plus follow-up fix commits when addressing round-1 review feedback).
- Never commit failing gate checks or bypass git hooks.
- Never push or open PRs automatically unless explicitly requested in the user's instructions or `PRD.md`.
