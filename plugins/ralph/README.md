# `ralph` plugin

Autonomous Ralph loop skills and agents — interactive PRD planning, hub-and-spoke loop coordination with parallel file-disjoint fan-out, isolated task execution, and gate-running verification.

## Skills

| Skill | Description |
|---|---|
| `ralph-plan` | Clarify open decisions one at a time, decompose work into atomic tasks with dependencies, target files, acceptance criteria, and verification commands, and initialize `PRD.md` and `PROGRESS.md`. |
| `ralph-loop` | Coordinate an autonomous Ralph loop over `PRD.md` and `PROGRESS.md`, dispatching `ralph-executor` subagents (in parallel for file-disjoint tasks or serially) and verifying every commit with `ralph-reviewer` (`/ralph-loop`). |

## Agents

| Agent | Description |
|---|---|
| `ralph-planner` | Interactive PRD planner that settles open decisions with the user and authors `PRD.md` and `PROGRESS.md` ready for autonomous execution. |
| `ralph-coordinator` | Hub-and-spoke loop orchestrator that reads `PRD.md`, `PROGRESS.md`, and `git log`, dispatches `ralph-executor` and `ralph-reviewer` subagents, enforces the 2-round review cap, and runs the final verification gate. |
| `ralph-executor` | Fresh-context worktree executor that implements one assigned task (or fixes round-2 review findings and x-failing tests), runs the local verification gate, updates `PROGRESS.md`, and commits with Conventional Commits. |
| `ralph-reviewer` | Fresh-context gate-running verifier that inspects the diff, runs real checks, commits reproducible x-failing regression tests on `FAIL` without touching production code, and returns a severity-classified verdict. |

## Install

```bash
# Claude Code / Copilot CLI
/plugin install ralph@ralph-copilot
```

Every harness (Claude Code, Copilot CLI, VS Code, Codex, opencode, pi, OMP and Antigravity), updates and local development: [docs/install.md](../../docs/install.md).
