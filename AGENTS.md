# AGENTS.md — contributor guide

This repository is a **cross-harness plugin marketplace** shipping the **`ralph`** plugin (skills `ralph-plan` and `ralph-loop`; agents `ralph-planner`, `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer`) for **Claude Code**, **GitHub Copilot CLI**, **VS Code Copilot**, **Codex CLI**, **opencode**, **pi**, **OMP**, and **Antigravity**.

- Loop design, `PRD.md` / `PROGRESS.md` formats, and review protocol: [docs/architecture.md](docs/architecture.md)
- Per-harness support matrix and parity rules: [docs/compatibility.md](docs/compatibility.md)
- Install, local development, upgrade, and verification runbook: [docs/install.md](docs/install.md)

Read this file before making changes, then run `make help` to inspect available targets.

---

## Authored vs generated layout

```text
.
├── .claude-plugin/
│   └── marketplace.json                AUTHORED — single marketplace consumed by Claude, Copilot CLI, VS Code, Codex, and OMP
├── src/                                AUTHORED — TypeScript sources compiled to tracked .mjs files
│   ├── eslint.config.mts               → eslint.config.mjs
│   ├── scripts/*.mts                   → scripts/*.mjs
│   └── tests/*.test.mts                → tests/*.test.mjs
├── scripts/*.mjs                       GENERATED — compiled from src/scripts/*.mts (never edit directly)
├── tests/*.test.mjs                    GENERATED — compiled from src/tests/*.test.mts (never edit directly)
├── plugins/ralph/
│   ├── .claude-plugin/plugin.json      AUTHORED — Claude & VS Code manifest (no `skills` or `agents` keys)
│   ├── README.md                       AUTHORED — plugin index listing all skills and agents
│   ├── skills/
│   │   ├── ralph-plan/SKILL.md         AUTHORED — agentskills.io spec, shared by all 8 harnesses
│   │   └── ralph-loop/SKILL.md         AUTHORED — agentskills.io spec, shared by all 8 harnesses
│   ├── agents/
│   │   ├── <name>.md                   AUTHORED — Claude-format agent (Claude, VS Code, OMP read as-is)
│   │   └── <name>.yaml                 AUTHORED — optional per-harness overrides (`copilot:`, `codex:`, `opencode:`, `antigravity:`)
│   ├── .github/plugin/plugin.json      GENERATED — Copilot CLI manifest (adds `agents: ["./.generated/copilot/"]`)
│   ├── .codex-plugin/plugin.json       GENERATED — Codex CLI manifest
│   ├── .antigravity-plugin/plugin.json GENERATED — Antigravity manifest
│   └── .generated/                     GENERATED — never edit directly
│       ├── copilot/<name>.agent.md
│       ├── codex/<name>.toml
│       ├── opencode/<name>.md
│       └── antigravity/<name>.md
├── docs/                               AUTHORED — architecture, compatibility, and install documentation
├── package.json                        AUTHORED — repo version authority + pi package manifest (`pi.skills`)
├── .heavy-weights                      AUTHORED — target weight classes for `heavy.sh`
├── Makefile                            AUTHORED — canonical command surface
├── AGENTS.md                           this file (contributor instructions for AI coding agents)
└── README.md                           human-facing overview, quickstart, and index
```

### Editing rules

- Edit TypeScript sources under `src/` (`src/scripts/*.mts`, `src/tests/*.test.mts`, `src/eslint.config.mts`), never the emitted `scripts/*.mjs`, `tests/*.test.mjs`, or `eslint.config.mjs`.
- Edit authored plugin files under `plugins/ralph/.claude-plugin/plugin.json`, `plugins/ralph/skills/`, and `plugins/ralph/agents/*.{md,yaml}`, never `plugins/ralph/.generated/**` or the generated `.github/plugin/plugin.json`, `.codex-plugin/plugin.json`, and `.antigravity-plugin/plugin.json`.
- After any source, agent, or manifest edit, run `make build`, then `make validate`.

---

## Design constraints (do not violate)

These invariants are load-bearing and enforced by `make validate` (`scripts/validate.mjs` and `scripts/parity.mjs`):

| Constraint | Why |
|---|---|
| No `skills` or `agents` keys in `plugins/ralph/.claude-plugin/plugin.json`. | Claude Code rejects `skills` and treats `agents` as an explicit file list instead of auto-discovery. Copilot's `"agents": ["./.generated/copilot/"]` lives only in `.github/plugin/plugin.json`. |
| No `*.agent.md` files inside `plugins/ralph/agents/`. | Claude Code loads every `*.md` in `agents/`; a sibling `*.agent.md` double-loads and shadows `<name>.md`. Copilot agent files belong strictly in `plugins/ralph/.generated/copilot/`. |
| No `.plugin/plugin.json` or root `plugin.json` inside a plugin directory. | VS Code Copilot detects plugin format from manifest priority; either file switches VS Code away from Claude format and breaks skill/agent discovery. |
| No `bin/` directory inside a plugin. | Hosted/synced Claude environments skip plugins containing `bin/`. |
| Frontmatter `name` in `agents/<name>.md` equals the filename stem `<name>`. | Cross-harness references, subagent dispatch, and generated filenames depend on a 1:1 match. |
| Skill `name` in `SKILL.md` is kebab-case and equals its directory name. | VS Code silently skips skills whose `name` does not match the directory. |
| Skill `description` is `<= 400` characters, and skills are self-contained with **no links to `docs/`**. | Keeps skill metadata within harness listing budgets and guarantees installed skills have no broken links to repository docs that do not ship with the plugin. |
| Root `package.json` keeps `"pi": { "skills": ["./plugins/*/skills"] }`. | pi installs skills directly from the root package manifest. |

---

## Makefile targets

`Makefile` is the canonical command surface. Do not invoke underlying build or validation scripts directly when a target exists.

| Target | Purpose |
|---|---|
| `make help` | List all targets with descriptions. |
| `make build` | Compile `src/**/*.mts` to tracked `.mjs` files, then generate `plugins/*/.generated/**` and per-harness `plugin.json` manifests. |
| `make validate` | Run all repository invariant checks (build sync, manifests, skills, marketplace, README links, and 8-harness parity via `scripts/parity.mjs`). |
| `make lint` | Run `make validate`, ESLint (`--max-warnings=0`), and Prettier format check. |
| `make typecheck` | Type-check TypeScript sources (`tsconfig.json`) without emitting files. |
| `make format` | Format TypeScript sources and tooling JSON files with Prettier. |
| `make format-check` | Verify Prettier formatting without modifying files. |
| `make test` | Run unit tests (`node --test tests/*.test.mjs`, Node 22+). |
| `make check-fast` | Fast local gate: `validate` + `typecheck` + `test`. |
| `make check` | Full CI gate: `lint` + `typecheck` + `test`. |
| `make prepush` | Pre-push verification gate (alias for `check`). |
| `make install` | Copy files for harnesses that cannot consume everything from the marketplace (`HARNESS="codex opencode antigravity"` by default). |
| `make clean` | Remove generated files (`plugins/*/.generated` and generated per-harness `plugin.json` manifests). |

Target weight classes for `heavy.sh` (used to throttle concurrent heavy work) are declared in `.heavy-weights`.

Always run `make check-fast` (or `make check` before pushing) after edits.

---

## Versioning rules

Use Semantic Versioning (`MAJOR.MINOR.PATCH`) and keep all three authored version fields in sync:

1. `package.json` (`version` — repository version authority)
2. `.claude-plugin/marketplace.json` (`metadata.version` and the `ralph` entry's `version`)
3. `plugins/ralph/.claude-plugin/plugin.json` (`version`)

After updating versions, run `make build` so the generated `.github/plugin/plugin.json`, `.codex-plugin/plugin.json`, and `.antigravity-plugin/plugin.json` pick up the new version, then run `make validate`. Installed plugin caches refresh only when the version changes.

---

## Repository conventions

- Change `main` only through squash-merged PRs with Conventional Commit titles (validated by `.github/workflows/pr-title.yml`).
- Keep `AGENTS.md`, `README.md`, and `docs/` distinct: `AGENTS.md` is for coding agents contributing to this repo, `README.md` is for human users, and `docs/` is the source of truth for architecture, compatibility, and operational runbooks. Never duplicate `docs/` inside `AGENTS.md` or put contributor/agent instructions in `README.md`.
- Keep all examples generic (for example `acme/app`).
