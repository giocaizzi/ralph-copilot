<div align="center">

<img src="assets/ralph-copilot.png" height="200" alt="Ralph Copilot">

# Ralph Loop

**Autonomous coding loop plugin for Claude Code, GitHub Copilot CLI, VS Code Copilot, Codex CLI, opencode, pi, OMP and Antigravity.**

[![CI](https://github.com/giocaizzi/ralph-copilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/giocaizzi/ralph-copilot/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

A cross-harness implementation of Geoffrey Huntley's [**Ralph Wiggum as a "software engineer"**](https://ghuntley.com/ralph/) pattern, packaged as a standard plugin with skills and specialized agents.

**Ralph Loop = Fresh context + Filesystem memory (`PRD.md` & `PROGRESS.md`) + Git versioning**

Instead of letting a single long conversation accumulate stale context, the Ralph Loop plans once into `PRD.md` and `PROGRESS.md`, then iterates through atomic tasks using fresh subagent contexts. Every task is implemented, checked against the repository's own verification gate, committed with a Conventional Commit, and verified independently by a gate-running reviewer before the loop advances.

## Execution Flow

```mermaid
sequenceDiagram
    participant U as User
    participant P as ralph-planner (/ralph-plan)
    participant C as ralph-coordinator (/ralph-loop)
    participant E as ralph-executor
    participant R as ralph-reviewer
    participant FS as Filesystem & Git

    U->>P: Requirements
    P->>FS: Write PRD.md + PROGRESS.md
    P-->>U: Handoff: Start Ralph Loop (or /ralph-loop)

    U->>C: Start /ralph-loop

    loop Until all tasks complete
        C->>FS: Read PRD.md + PROGRESS.md
        C->>+E: Dispatch task (parallel if file-disjoint, else serial)
        E->>FS: Implement task & run local verification gate
        E->>FS: Update PROGRESS.md & git commit ("feat(scope): ... [Task-XXX]")
        E-->>-C: Completion summary

        loop Review (up to 2 rounds)
            C->>+R: Spawn reviewer (diff + acceptance criteria)
            R->>FS: Run verification gate & inspect diff
            opt FAIL (behavioral defect)
                R->>FS: Add x-failing test proof
            end
            R-->>-C: Verdict (PASS / FAIL + concrete notes)
            opt FAIL
                C->>+E: Fix review findings (fresh context)
                E->>FS: Fix, re-run gate, commit & update PROGRESS.md
                E-->>-C: Fix summary
            end
        end
        Note over C: If still failing after 2 rounds: split task or escalate
    end

    C-->>U: &lt;promise&gt;COMPLETE&lt;/promise&gt;
```

---

## Available Plugin

| Plugin | Description |
|---|---|
| [`ralph`](plugins/ralph/README.md) | Autonomous Ralph Loop workflow: planning and execution skills plus four specialized agents (`ralph-planner`, `ralph-coordinator`, `ralph-executor`, `ralph-reviewer`). |

### Skills

| Skill | Purpose |
|---|---|
| `ralph-plan` | Turn requirements into an actionable `PRD.md` (with file-scoped atomic tasks and acceptance criteria) and initialize `PROGRESS.md`. |
| `ralph-loop` | Run the autonomous execution loop from `PRD.md` and `PROGRESS.md`, coordinating executors and independent reviews until `<promise>COMPLETE</promise>`. |

### Agents

| Agent | Role |
|---|---|
| `ralph-planner` | Interactive planner that breaks requirements into atomic, verifiable tasks in `PRD.md`, initializes `PROGRESS.md`, and offers the `Start Ralph Loop` handoff. |
| `ralph-coordinator` | Orchestrator that reads `PRD.md` and `PROGRESS.md`, schedules serial or parallel file-disjoint tasks, drives the 2-round review loop, and signals `<promise>COMPLETE</promise>`. |
| `ralph-executor` | Fresh-context implementer that completes one task, runs the repository's local verification gate, updates `PROGRESS.md`, and creates a Conventional Commit (`feat(scope): ... [Task-XXX]`). |
| `ralph-reviewer` | Independent verifier that runs the verification gate, inspects the diff against `PRD.md` acceptance criteria, writes an x-failing test proof on `FAIL`, and returns a `PASS`/`FAIL` verdict. |

---

## Compatibility

| Capability | Claude Code | Copilot CLI | VS Code Copilot | Codex CLI | opencode | pi | OMP | Antigravity |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Skills (`ralph-plan`, `ralph-loop`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Agents (`ralph-*`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Native marketplace install | ✅ | ✅ | ✅ | 🟡 plugins (skills); agents via `make install` | — (`make install`) | ✅ (`pi install`) | ✅ | — (`make install`) |

> **VS Code Copilot uses the native plugin system:** VS Code Copilot now natively supports marketplace plugins via `chat.plugins.marketplaces` / `@agentPlugins` and automatically loads plugins installed by GitHub Copilot CLI. Legacy manual `.agent.md` file copying and `chat.agentFilesLocations` configuration are no longer needed.

See [docs/compatibility.md](docs/compatibility.md) for how each harness loads manifests, skills, agents, and model/effort tiers.

---

## Quickstart Install

| Harness | Install |
|---|---|
| Claude Code | `claude plugin marketplace add giocaizzi/ralph-copilot`, then `claude plugin install ralph@ralph-copilot` |
| GitHub Copilot CLI | `copilot plugin marketplace add giocaizzi/ralph-copilot`, then `copilot plugin install ralph@ralph-copilot` |
| VS Code Copilot | Add `"chat.plugins.marketplaces": ["giocaizzi/ralph-copilot"]` and install `ralph` from `@agentPlugins` — or install via Copilot CLI (VS Code loads Copilot CLI plugins natively) |
| Codex CLI | `codex plugin marketplace add giocaizzi/ralph-copilot`, `codex plugin add ralph@ralph-copilot`, plus `make install HARNESS=codex` from a clone for agents |
| opencode | `make install HARNESS=opencode` from a clone |
| pi | `pi install git:github.com/giocaizzi/ralph-copilot` |
| OMP | `omp plugin marketplace add giocaizzi/ralph-copilot`, then `omp plugin install ralph@ralph-copilot` |
| Antigravity | `make install HARNESS=antigravity` from a clone |

Full install, update, local checkout development, and verification instructions: [docs/install.md](docs/install.md).

---

## Quick Usage

1. **Plan your feature** with `/ralph-plan` (or select the `ralph-planner` agent):
   ```text
   /ralph-plan Add rate limiting and health checks to the acme/app API
   ```
   Review the generated `PRD.md` and edit tasks, file scopes, or acceptance criteria if needed.

2. **Start the autonomous loop** with `/ralph-loop` (or click the **Start Ralph Loop** handoff to `ralph-coordinator`):
   ```text
   /ralph-loop
   ```

3. **Monitor progress** via `PROGRESS.md` and `git log`. Each task gets an atomic Conventional Commit (`feat(scope): ... [Task-XXX]`), an independent gate-running review (up to 2 rounds before task split or escalation), and finishes with `<promise>COMPLETE</promise>`.

---

## Upgrading from v0.1 (Breaking Changes in v2.0)

Version `2.0.0` moves `ralph-copilot` from four manually copied Copilot agent files to a standard multi-harness plugin architecture:

- **Legacy root `agents/*.agent.md` removed:** Remove previously copied `Ralph*.agent.md` files from `<project>/.github/agents/` or `~/.copilot/agents/`, and remove any `"chat.agentFilesLocations"` entry pointing at a `ralph-copilot` clone from VS Code `settings.json`.
- **Native plugin installation:** Install `ralph@ralph-copilot` via your harness's marketplace (or `make install` / `pi install`). VS Code Copilot picks up marketplace and Copilot CLI plugins natively.
- **New skills:** Added `/ralph-plan` and `/ralph-loop` so the workflow can be started consistently on every harness.
- **Prefixed kebab-case agent names:** `RalphPlanner`, `RalphCoordinator`, `RalphExecutor`, and `RalphReviewer` are now `ralph-planner`, `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer`.
- **Active gate-running review loop:** `ralph-coordinator` now spawns `ralph-reviewer` independently after `ralph-executor` commits. The reviewer executes the repo's verification gate directly, writes an x-failing test proof on behavioral failures, and bounds retries to 2 rounds before splitting or escalating.

Step-by-step migration checklist: [docs/install.md#upgrading-from-v01-to-v20](docs/install.md#upgrading-from-v01-to-v20).

---

## Documentation

- [Architecture](docs/architecture.md) — `PRD.md` and `PROGRESS.md` formats, serial vs parallel file-disjoint dispatch, 2-round review loop, model/effort tiering, and commit conventions.
- [Compatibility](docs/compatibility.md) — 8-harness support matrix, manifest/skill/agent delivery, VS Code native plugin loading, and parity validation.
- [Installation & Upgrade Guide](docs/install.md) — install, update, local checkout testing, v0.1 migration, and verification runbook.

## Credits

Based on:

- [**Ralph Wiggum as a "software engineer"** by Geoffrey Huntley](https://ghuntley.com/ralph/)
- [Ralph](https://github.com/snarktank/ralph)
- [Claude Code Plugins](https://code.claude.com/docs/en/plugins) & [Agent Skills Standard](https://agentskills.io/specification)
- [GitHub Copilot CLI Plugins](https://docs.github.com/en/copilot/concepts/agents/copilot-cli/about-cli-plugins) & [VS Code Agent Plugins](https://code.visualstudio.com/docs/copilot/customization/agent-plugins)

## License

[MIT](LICENSE)
