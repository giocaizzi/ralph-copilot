.PHONY: help check check-fast prepush lint typecheck format format-check test install build validate clean

help: ## Show this help.
	@awk 'BEGIN {FS = ":.*##"; printf "Usage: make \033[36m<target>\033[0m\n\nTargets:\n"} /^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

build: ## Compile TypeScript, then generate plugins/*/.generated and plugin manifests.
	@npm run build:typescript
	@node scripts/build_agents.mjs

validate: ## Run all repo invariant checks (build sync, manifests, skills, marketplace, README, parity).
	@node scripts/validate.mjs

check: lint typecheck test ## Standard entrypoint: lint + typecheck + test.

check-fast: validate typecheck test ## Fast local gate: validate + typecheck + test.

prepush: check ## Pre-push gate: full check.

typecheck: ## Type-check the TypeScript sources without emitting runtime files.
	@npm run typecheck

format: ## Format TypeScript source and TypeScript tooling configuration.
	@npm run format

format-check: ## Check TypeScript source and TypeScript tooling formatting.
	@npm run format:check

lint: validate ## Repo invariant checks, ESLint, and Prettier formatting check.
	@npm run lint:typescript
	@npm run format:check

test: ## Run unit tests (Node 22+).
	@node --test $(wildcard tests/*.test.mjs)

install: ## Install what Codex, opencode and Antigravity cannot take from the marketplace. Usage: make install HARNESS="codex opencode antigravity"
	@node scripts/install.mjs $(or $(HARNESS),codex opencode antigravity)

clean: ## Remove all generated files (plugins/*/.generated, per-harness manifests).
	@rm -rf plugins/*/.generated
	@find plugins -type f \( -path '*/.github/plugin/plugin.json' -o -path '*/.codex-plugin/plugin.json' -o -path '*/.antigravity-plugin/plugin.json' \) -delete
	@echo "Removed generated files."
