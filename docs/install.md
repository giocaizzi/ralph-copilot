# Install, update, and verify

Runbook for installing, updating, developing locally, migrating from v0.1, and verifying `ralph-copilot` across all eight supported harnesses. For what each harness consumes, see [compatibility.md](compatibility.md).

**When:** Setting up `ralph-copilot` on a machine, updating to a new release, migrating from v0.1, or testing local changes from a checkout.
**Preconditions:** Your target harness is installed and signed in. For harnesses that install from a clone (`codex` agents, `opencode`, `antigravity`) or local development, `git`, `make`, and Node.js 22+ must be on `PATH`.

---

## Claude Code

### Install
```bash
claude plugin marketplace add giocaizzi/ralph-copilot
claude plugin install ralph@ralph-copilot
```

### Update
```bash
claude plugin marketplace update ralph-copilot
claude plugin update ralph@ralph-copilot
```
Inside an open session, run `/reload-plugins` to pick up updated skills and agents.

### Verify
- Run `/plugin` and confirm `ralph@ralph-copilot` is listed as installed.
- Run `/agents` and confirm `ralph-planner`, `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer` appear.
- Type `/ralph-` and confirm `ralph-plan` and `ralph-loop` appear.

---

## GitHub Copilot CLI

### Install
```bash
copilot plugin marketplace add giocaizzi/ralph-copilot
copilot plugin install ralph@ralph-copilot
```

### Update
```bash
copilot plugin marketplace update ralph-copilot
copilot plugin update ralph@ralph-copilot
```

### Verify
- Run `copilot plugin list` and confirm `ralph@ralph-copilot` is listed.
- In a session, run `/agent` and confirm `ralph-planner`, `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer` appear.

---

## VS Code Copilot

VS Code Copilot uses the native plugin marketplace system and also loads plugins installed by GitHub Copilot CLI automatically.

### Install (Option A — VS Code Marketplace Settings)
1. Ensure `"chat.plugins.enabled": true` in VS Code `settings.json`.
2. Add the marketplace to `settings.json`:
   ```jsonc
   {
     "chat.plugins.marketplaces": ["giocaizzi/ralph-copilot"]
   }
   ```
3. Open the Extensions view, search `@agentPlugins`, and install **`ralph`** (or run **Chat: Install Plugin From Source** from the Command Palette).

### Install (Option B — Shared with Copilot CLI)
Run the two **GitHub Copilot CLI** commands above. VS Code loads Copilot CLI-installed plugins natively without extra settings.

### Update
Update from `@agentPlugins` in the Extensions view, or run `copilot plugin marketplace update ralph-copilot` if installed via Copilot CLI.

### Verify
- Open the Command Palette and run **Chat: Open Agent Customizations**.
- Confirm `ralph-plan`, `ralph-loop`, and the four `ralph-*` agents are listed under the `ralph` plugin.

---

## Codex CLI

Codex CLI installs skills from the marketplace and reads agents as TOML files from `~/.codex/agents` (or `$CODEX_HOME/agents`).

### Install
```bash
# 1. Install skills from the marketplace
codex plugin marketplace add giocaizzi/ralph-copilot
codex plugin add ralph@ralph-copilot

# 2. Install agents from a clone
git clone https://github.com/giocaizzi/ralph-copilot ~/.local/share/ralph-copilot
make -C ~/.local/share/ralph-copilot install HARNESS=codex
```

### Update
```bash
codex plugin marketplace upgrade
git -C ~/.local/share/ralph-copilot pull --ff-only
make -C ~/.local/share/ralph-copilot install HARNESS=codex
```

### Verify
- Run `codex plugin list` and confirm `ralph@ralph-copilot` is installed.
- Confirm `~/.codex/agents/ralph-{planner,coordinator,executor,reviewer}.toml` exist.
- Invoke `$ralph:ralph-plan` or `$ralph:ralph-loop` in a Codex session.

---

## opencode

opencode has no remote plugin marketplace, so skills and agents are installed from a local clone into `~/.config/opencode/` (respects `$XDG_CONFIG_HOME`).

### Install
```bash
git clone https://github.com/giocaizzi/ralph-copilot ~/.local/share/ralph-copilot
make -C ~/.local/share/ralph-copilot install HARNESS=opencode
```

### Update
```bash
git -C ~/.local/share/ralph-copilot pull --ff-only
make -C ~/.local/share/ralph-copilot install HARNESS=opencode
```

### Verify
- Confirm `~/.config/opencode/skills/ralph-{plan,loop}/SKILL.md` exist (`node ~/.local/share/ralph-copilot/scripts/install.mjs --check opencode`).
- Run `opencode debug agents` and confirm `ralph-planner`, `ralph-coordinator`, `ralph-executor`, and `ralph-reviewer` are listed.

---

## pi

pi installs directly from the repository's root `package.json` (`pi.skills`).

### Install
```bash
pi install git:github.com/giocaizzi/ralph-copilot
```

### Update
```bash
pi update
```

### Verify
- Run `pi list` and confirm `ralph-copilot` is installed.
- Run `/skill:ralph-plan` or `/skill:ralph-loop` in a pi session.

---

## OMP

OMP installs the `ralph` plugin natively from `.claude-plugin/marketplace.json` and discovers both skills and Claude-format `agents/*.md`.

### Install
```bash
omp plugin marketplace add giocaizzi/ralph-copilot
omp plugin install ralph@ralph-copilot
```

### Update
```bash
omp plugin upgrade
```
Run `/reload-plugins` in an open session to refresh skills and agents.

### Verify
- Run `omp plugin list` (and `omp plugin doctor` if troubleshooting).
- Confirm `ralph-plan` and `ralph-loop` resolve via `/skill:ralph-plan` or `skill://ralph-plan`, and the four `ralph-*` agents are available to OMP's `task` tool.

---

## Antigravity

Antigravity installs skills and generated agents from a local clone into `~/.gemini/config/` (respects `$GEMINI_CONFIG_DIR`).

### Install
```bash
git clone https://github.com/giocaizzi/ralph-copilot ~/.local/share/ralph-copilot
make -C ~/.local/share/ralph-copilot install HARNESS=antigravity
```

### Update
```bash
git -C ~/.local/share/ralph-copilot pull --ff-only
make -C ~/.local/share/ralph-copilot install HARNESS=antigravity
```

### Verify
- Confirm `~/.gemini/config/skills/ralph-{plan,loop}/SKILL.md` and `~/.gemini/config/agents/ralph-{planner,coordinator,executor,reviewer}.md` exist.
- Start a session and confirm `/ralph-plan`, `/ralph-loop`, and the four `ralph-*` agents are available.

---

## Local checkout development

To work on `ralph-copilot` locally and load your working tree directly into a harness:

```bash
git clone https://github.com/giocaizzi/ralph-copilot
cd ralph-copilot
npm ci
make build
make check
```

Load the local checkout in your harness:

| Harness | Load from checkout |
|---|---|
| Claude Code | `claude --plugin-dir ./plugins/ralph` |
| GitHub Copilot CLI | `copilot plugin marketplace add "$PWD"`, then `copilot plugin install ralph@ralph-copilot` |
| VS Code Copilot | Add `"chat.pluginLocations": { "/abs/path/to/ralph-copilot/plugins/ralph": true }` in `settings.json` |
| Codex CLI | `codex plugin marketplace add "$PWD"`, `codex plugin add ralph@ralph-copilot`, plus `make install HARNESS=codex` |
| opencode | `make install HARNESS=opencode` |
| pi | `pi install "$PWD"` |
| OMP | `omp plugin marketplace add "$PWD"`, then `omp plugin install ralph@ralph-copilot` |
| Antigravity | `make install HARNESS=antigravity` |

To test without touching your primary configuration, isolate the harness home directory using its override variable (`COPILOT_HOME`, `CODEX_HOME`, `XDG_CONFIG_HOME`, `PI_CODING_AGENT_DIR`, or `GEMINI_CONFIG_DIR`).

---

## Upgrading from v0.1 to v2.0

v2.0 removes the legacy root `agents/*.agent.md` files and switches to native plugin packaging.

### Migration steps
1. Remove any legacy `Ralph*.agent.md` files you previously copied into project or global directories:
   ```bash
   # Per-project copy (if used in e.g. acme/app)
   rm -f .github/agents/RalphPlanner.agent.md \
         .github/agents/RalphCoordinator.agent.md \
         .github/agents/RalphExecutor.agent.md \
         .github/agents/RalphReviewer.agent.md

   # Global Copilot CLI copy (if used)
   rm -f ~/.copilot/agents/RalphPlanner.agent.md \
         ~/.copilot/agents/RalphCoordinator.agent.md \
         ~/.copilot/agents/RalphExecutor.agent.md \
         ~/.copilot/agents/RalphReviewer.agent.md
   ```
2. In VS Code `settings.json`, remove any `"chat.agentFilesLocations"` entry pointing to a local `ralph-copilot` clone.
3. Install v2.0 using the section for your harness above (`ralph@ralph-copilot`, `pi install`, or `make install`).
4. Update any saved prompts or shortcuts to the new names:
   - Entrypoint skills: `/ralph-plan`, `/ralph-loop`
   - Agents: `ralph-planner`, `ralph-coordinator`, `ralph-executor`, `ralph-reviewer`

### Rollback
To roll back to v0.1, uninstall the `ralph@ralph-copilot` plugin from your harness (or remove installed files from `~/.codex/agents/`, `~/.config/opencode/`, or `~/.gemini/config/`), check out the last `v0.1.x` git tag, and restore `agents/*.agent.md` into `.github/agents/`.

---

## Verification runbook

Run the repository gate from a checkout to verify build sync, manifests, skills, README references, TypeScript types, lint, unit tests, and 8-harness parity:

```bash
make check-fast   # validate + typecheck + test
make check        # validate + eslint + prettier + typecheck + test (full CI gate)
```

Expected result: all validation sections report `OK`, TypeScript compiles cleanly, ESLint/Prettier pass with zero warnings, and all unit tests pass.

**Last verified:** 2026-11-29 (documentation updated for v2.0.0 multi-harness architecture)
