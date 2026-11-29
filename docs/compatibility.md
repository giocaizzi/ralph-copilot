# Compatibility

How the `ralph` plugin (`ralph-plan`, `ralph-loop`, and the four `ralph-*` agents) is delivered and executed across all eight supported harnesses, plus how repository validation enforces parity. For install commands, see [install.md](install.md).

## 8-harness matrix

| Capability | Claude Code | Copilot CLI | VS Code Copilot | Codex CLI | opencode | pi | OMP | Antigravity |
|---|---|---|---|---|---|---|---|---|
| **Install mechanism** | Marketplace (`claude plugin`) | Marketplace (`copilot plugin`) | Marketplace (`chat.plugins.marketplaces` / `@agentPlugins`) or Copilot CLI install | Marketplace (skills) + `make install HARNESS=codex` (agents) | `make install HARNESS=opencode` from a clone | `pi install git:github.com/giocaizzi/ralph-copilot` | Marketplace (`omp plugin`) | `make install HARNESS=antigravity` from a clone |
| **Marketplace file** | `.claude-plugin/marketplace.json` | `.claude-plugin/marketplace.json` | `.claude-plugin/marketplace.json` | `.claude-plugin/marketplace.json` | — (local copy) | — (`package.json#pi`) | `.claude-plugin/marketplace.json` | — (local copy) |
| **Plugin manifest** | `.claude-plugin/plugin.json` | `.github/plugin/plugin.json` (generated) | `.claude-plugin/plugin.json` (Claude format) | `.codex-plugin/plugin.json` (generated) | — | Root `package.json` (`pi.skills`) | `.claude-plugin/plugin.json` (Claude format) | `.antigravity-plugin/plugin.json` (generated) |
| **Skills (`ralph-plan`, `ralph-loop`)** | `skills/*/SKILL.md` (`/ralph:ralph-plan`, `/ralph-plan`, `Skill` tool) | `skills/*/SKILL.md` (`/ralph-plan`, `skill` tool) | `skills/*/SKILL.md` (`skill` tool, slash invocation) | `skills/*/SKILL.md` (`$ralph:ralph-plan`, `$ralph:ralph-loop`) | Copied to `~/.config/opencode/skills/` (`/ralph-plan`, `skill` tool) | Loaded from `package.json#pi.skills` (`/skill:ralph-plan`, `/skill:ralph-loop`) | `skills/*/SKILL.md` (`/skill:ralph-plan`, `read skill://ralph-plan`) | Copied to `~/.gemini/config/skills/` (`/ralph-plan`, `read_file` of `SKILL.md`) |
| **Agents (`ralph-*`)** | `agents/*.md` | `.generated/copilot/*.agent.md` | `agents/*.md` (Claude format) | `.generated/codex/*.toml` copied to `~/.codex/agents/` | `.generated/opencode/*.md` copied to `~/.config/opencode/agents/` | `agents/*.md` (Claude-format prompts; invoked via session or subagent runner) | `agents/*.md` discovered natively by OMP's `task` tool | `.generated/antigravity/*.md` copied to `~/.gemini/config/agents/` |
| **Model & effort tiers** | Native `model` and `effort` from `agents/*.md` frontmatter | Session model by default; configurable per agent in Copilot user settings (`subagents.agents.ralph:<agent>`) | Session model (VS Code reads Claude-format `agents/*.md` without mapping Claude model aliases) | Effort from `model_reasoning_effort` in `.generated/codex/*.toml`; inherits session model | Inherits session model (no Claude model alias emitted) | Inherits session model; effort mapped when spawning with thinking level | Claude `model` and `effort` discarded; inherits session model unless configured in OMP | Effort preserved where supported; inherits session model |
| **Subagent skill access** | `Skill` tool included in agent `tools` list | `skill` tool included in `copilot:` override `tools` list | Reads `SKILL.md` on demand via file read tool | Subagent prompt lists available skills; reads `SKILL.md` on demand | Subagent has `skill` tool | Reads `SKILL.md` when read/shell tools are enabled | Subagent reads `skill://<name>` | Subagent reads `SKILL.md` via `read_file` |
| **Handoffs & parallel dispatch** | Parallel `Agent` subagent dispatch; worktree isolation supported | Subagent dispatch + `handoffs` metadata in `.generated/copilot/*.agent.md` | Subagent dispatch + UI handoff button from planner to coordinator | `spawn_agent` subagent dispatch | Subagent dispatch (requires `subagent_depth >= 2` for nested spawns) | Sequential/subprocess subagent execution | Native `task` subagent dispatch | `invoke_subagent` dispatch |

## VS Code Copilot native plugin loading

In v0.1, VS Code Copilot users had to clone the repository and copy `agents/*.agent.md` into `.github/agents/` or configure `chat.agentFilesLocations` in `settings.json`.

In v2.0, **VS Code Copilot natively uses the marketplace / Copilot CLI plugin system**:

- Adding `"chat.plugins.marketplaces": ["giocaizzi/ralph-copilot"]` in VS Code settings exposes the `ralph` plugin in the Extensions view (`@agentPlugins`) and **Chat: Install Plugin From Source**.
- Installing `ralph@ralph-copilot` via **GitHub Copilot CLI** also makes the plugin available in VS Code automatically — VS Code loads Copilot CLI-installed plugins natively.
- VS Code detects `plugins/ralph/` as **Claude format** because `.claude-plugin/plugin.json` is present and neither `.plugin/plugin.json` nor a plugin-root `plugin.json` exists. Under Claude format, VS Code loads `skills/*/SKILL.md` and `agents/*.md` directly and ignores `.github/plugin/plugin.json` and `.generated/`.

This is why `make validate` forbids `.plugin/plugin.json` and root `plugin.json` inside `plugins/ralph/`: either file would divert VS Code's format detector away from the Claude layout.

## How each harness consumes the repository

```text
Authored sources                              Consumed by
───────────────────────────────────────────────────────────────────────────────
.claude-plugin/marketplace.json            →  Claude Code, Copilot CLI, VS Code, Codex CLI, OMP
package.json (`pi.skills`)                 →  pi
plugins/ralph/skills/*/SKILL.md            →  All 8 harnesses (copied for opencode, Antigravity)
plugins/ralph/.claude-plugin/plugin.json   →  Claude Code, VS Code Copilot, OMP
plugins/ralph/agents/*.md                  →  Claude Code, VS Code Copilot, OMP, pi
plugins/ralph/.github/plugin/plugin.json   →  Copilot CLI (generated)
plugins/ralph/.generated/copilot/*.agent.md → Copilot CLI (generated)
plugins/ralph/.codex-plugin/plugin.json    →  Codex CLI (generated)
plugins/ralph/.generated/codex/*.toml      →  Codex CLI via `make install HARNESS=codex` (generated)
plugins/ralph/.generated/opencode/*.md     →  opencode via `make install HARNESS=opencode` (generated)
plugins/ralph/.antigravity-plugin/plugin.json → Antigravity (generated)
plugins/ralph/.generated/antigravity/*.md  →  Antigravity via `make install HARNESS=antigravity` (generated)
```

Why Copilot CLI and Claude Code use separate agent directories: Claude Code scans `agents/` for every `*.md` file (including `*.agent.md`) and double-loads if both exist in the same folder. Keeping Copilot's `.agent.md` files under `.generated/copilot/` and pointing only `.github/plugin/plugin.json` at `["./.generated/copilot/"]` avoids shadowing on Claude Code while giving Copilot CLI native `.agent.md` metadata (including `handoffs`).

## Parity enforcement (`make validate` and `scripts/parity.mjs`)

Every pull request and local check runs `make validate` (`scripts/validate.mjs`), which invokes `scripts/parity.mjs` to guarantee that no skill or agent silently drops off a harness:

1. **Build synchronization:** Compiled `scripts/*.mjs` and `tests/*.test.mjs` match `src/**/*.mts`; `.generated/**` and per-harness manifests (`.github/plugin/plugin.json`, `.codex-plugin/plugin.json`, `.antigravity-plugin/plugin.json`) match `agents/*.{md,yaml}` and `.claude-plugin/plugin.json`.
2. **Manifest hygiene:** `.claude-plugin/plugin.json` has no `skills` or `agents` keys; no `.plugin/plugin.json`, root `plugin.json`, or `bin/` directory exists inside a plugin; versions match across `package.json`, `.claude-plugin/marketplace.json`, and all plugin manifests.
3. **Skill hygiene:** Every `SKILL.md` has valid YAML frontmatter, kebab-case `name` matching its directory, a `description` of at most 400 characters, and no links into `docs/` (skills ship standalone).
4. **README sync:** Root `README.md` links [`ralph`](../plugins/ralph/README.md) and the plugin README indexes every skill and agent on disk.
5. **Harness parity (`scripts/parity.mjs`):** Verifies that every authored skill (`ralph-plan`, `ralph-loop`) and agent (`ralph-planner`, `ralph-coordinator`, `ralph-executor`, `ralph-reviewer`) reaches all eight harnesses through the marketplace, `package.json#pi`, or the `scripts/install.mjs` plan, with consistent effort tiers and no unintended model pinning in non-Claude targets.

## Operating systems and runtime requirements

- **OS:** macOS, Linux, and Windows.
- **Node.js:** Node 22+ is required when running `make build`, `make validate`, `make test`, or `make install` from a local clone. Marketplace-only installs (Claude Code, Copilot CLI, VS Code Copilot, OMP, pi) do not require cloning the repo.
