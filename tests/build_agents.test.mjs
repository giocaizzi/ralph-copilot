import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAgent, buildAntigravityManifest, buildCodex, buildCopilotManifest, run, } from "../scripts/build_agents.mjs";
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function loadJsonObject(filePath) {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8"));
    assert.ok(isRecord(parsed), `${filePath} should be a JSON object`);
    return parsed;
}
function makeTempRepo() {
    const root = mkdtempSync(join(tmpdir(), "ralph-build-agents-"));
    const pluginDir = join(root, "plugins", "ralph");
    mkdirSync(join(pluginDir, ".claude-plugin"), { recursive: true });
    mkdirSync(join(pluginDir, "agents"), { recursive: true });
    writeFileSync(join(pluginDir, ".claude-plugin", "plugin.json"), JSON.stringify({
        name: "ralph",
        version: "2.0.0",
        description: "Test ralph plugin",
    }, null, 2) + "\n");
    return root;
}
void test("buildAgent: emits copilot, codex, opencode, and antigravity artifacts with overrides", () => {
    const root = makeTempRepo();
    try {
        const pluginDir = join(root, "plugins", "ralph");
        const agentPath = join(pluginDir, "agents", "executor.md");
        writeFileSync(agentPath, [
            "---",
            "name: executor",
            "description: Runs a single Ralph loop iteration.",
            "model: sonnet",
            "effort: medium",
            "tools: Read, Edit, Bash, Skill",
            "---",
            "",
            "Execute one task cleanly.",
            "",
        ].join("\n"));
        writeFileSync(join(pluginDir, "agents", "executor.yaml"), [
            "copilot:",
            "  tools: [read, edit, execute, skill]",
            "codex:",
            "  model_reasoning_effort: medium",
            "opencode:",
            "  temperature: 0.2",
            "",
        ].join("\n"));
        assert.equal(buildAgent(agentPath, false, root), true);
        assert.equal(buildAgent(agentPath, true, root), true);
        const copilotPath = join(pluginDir, ".generated", "copilot", "executor.agent.md");
        const codexPath = join(pluginDir, ".generated", "codex", "executor.toml");
        const opencodePath = join(pluginDir, ".generated", "opencode", "executor.md");
        const antigravityPath = join(pluginDir, ".generated", "antigravity", "executor.md");
        for (const file of [
            copilotPath,
            codexPath,
            opencodePath,
            antigravityPath,
        ]) {
            assert.ok(existsSync(file), `expected ${file} to exist`);
        }
        const copilotContent = readFileSync(copilotPath, "utf-8");
        assert.match(copilotContent, /^name: executor$/m);
        assert.match(copilotContent, /- skill$/m);
        assert.ok(!/^model:/m.test(copilotContent));
        const codexContent = readFileSync(codexPath, "utf-8");
        assert.match(codexContent, /^name = "executor"$/m);
        assert.match(codexContent, /^model_reasoning_effort = "medium"$/m);
        assert.match(codexContent, /^developer_instructions = "Execute one task cleanly\.\\n"$/m);
        const opencodeContent = readFileSync(opencodePath, "utf-8");
        assert.match(opencodeContent, /^mode: subagent$/m);
        assert.match(opencodeContent, /^temperature: 0\.2$/m);
        const antigravityContent = readFileSync(antigravityPath, "utf-8");
        assert.match(antigravityContent, /- read_file$/m);
        assert.match(antigravityContent, /- edit_file$/m);
        assert.match(antigravityContent, /- run_command$/m);
        assert.match(antigravityContent, /- manage_task$/m);
        assert.ok(!/- search_web$/m.test(antigravityContent));
        // Drift detection under --check
        writeFileSync(codexPath, "# drifted\n");
        assert.equal(buildAgent(agentPath, true, root), false);
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});
void test("buildAgent: rejects mismatched name, missing description, and unknown override keys", () => {
    const root = makeTempRepo();
    try {
        const agentsDir = join(root, "plugins", "ralph", "agents");
        const badName = join(agentsDir, "planner.md");
        writeFileSync(badName, "---\nname: other\ndescription: Wrong name.\n---\n\nBody.\n");
        assert.equal(buildAgent(badName, false, root), false);
        const noDesc = join(agentsDir, "reviewer.md");
        writeFileSync(noDesc, "---\nname: reviewer\n---\n\nBody.\n");
        assert.equal(buildAgent(noDesc, false, root), false);
        const badOverride = join(agentsDir, "coordinator.md");
        writeFileSync(badOverride, "---\nname: coordinator\ndescription: Coordinates.\n---\n\nBody.\n");
        writeFileSync(join(agentsDir, "coordinator.yaml"), "unknown_harness:\n  foo: bar\n");
        assert.equal(buildAgent(badOverride, false, root), false);
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});
void test("manifest builders: emit Copilot, Codex, and Antigravity manifests and verify --check", () => {
    const root = makeTempRepo();
    try {
        const pluginDir = join(root, "plugins", "ralph");
        assert.equal(buildCopilotManifest(pluginDir, false, root), true);
        assert.equal(buildCodex(pluginDir, false, root), true);
        assert.equal(buildAntigravityManifest(pluginDir, false, root), true);
        assert.equal(buildCopilotManifest(pluginDir, true, root), true);
        assert.equal(buildCodex(pluginDir, true, root), true);
        assert.equal(buildAntigravityManifest(pluginDir, true, root), true);
        const copilot = loadJsonObject(join(pluginDir, ".github", "plugin", "plugin.json"));
        assert.deepEqual(copilot.agents, ["./.generated/copilot/"]);
        assert.equal(copilot.version, "2.0.0");
        const codex = loadJsonObject(join(pluginDir, ".codex-plugin", "plugin.json"));
        assert.equal(codex.version, "2.0.0");
        assert.equal(codex.hooks, undefined);
        const antigravity = loadJsonObject(join(pluginDir, ".antigravity-plugin", "plugin.json"));
        assert.equal(antigravity.$schema, "https://antigravity.google/schemas/v1/plugin.json");
        assert.equal(antigravity.version, "2.0.0");
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});
void test("buildCodex: strips modules and clamps SessionEnd timeout without rewriting command flags", () => {
    const root = makeTempRepo();
    try {
        const pluginDir = join(root, "plugins", "ralph");
        mkdirSync(join(pluginDir, "hooks"), { recursive: true });
        writeFileSync(join(pluginDir, "hooks", "hooks.json"), JSON.stringify({
            modules: ["./mod.mjs"],
            hooks: {
                SessionEnd: [
                    {
                        hooks: [
                            {
                                type: "command",
                                command: "node ${CLAUDE_PLUGIN_ROOT}/hooks/end.mjs",
                                timeout: 10,
                            },
                        ],
                    },
                ],
            },
        }));
        assert.equal(buildCodex(pluginDir, false, root), true);
        const codexManifest = loadJsonObject(join(pluginDir, ".codex-plugin", "plugin.json"));
        assert.equal(codexManifest.hooks, "./.generated/codex/hooks.json");
        const codexHooks = loadJsonObject(join(pluginDir, ".generated", "codex", "hooks.json"));
        assert.equal("modules" in codexHooks, false);
        const rawHooks = JSON.stringify(codexHooks);
        assert.ok(rawHooks.includes('"timeout":3'));
        assert.ok(rawHooks.includes('"command":"node ${CLAUDE_PLUGIN_ROOT}/hooks/end.mjs"'));
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});
void test("run: builds and checks a full plugin tree", () => {
    const root = makeTempRepo();
    try {
        const agentPath = join(root, "plugins", "ralph", "agents", "planner.md");
        writeFileSync(agentPath, "---\nname: planner\ndescription: Plans work.\n---\n\nPlan carefully.\n");
        assert.equal(run(["--check"], root), false);
        assert.equal(run([], root), true);
        assert.equal(run(["--check"], root), true);
        // Deleting an authored agent marks its generated files stale in --check and prunes them on build
        rmSync(agentPath);
        assert.equal(run(["--check"], root), false);
        assert.equal(run([], root), true);
        assert.equal(run(["--check"], root), true);
        assert.ok(!existsSync(join(root, "plugins", "ralph", ".generated", "codex", "planner.toml")));
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});
