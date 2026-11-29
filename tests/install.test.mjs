import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, plan, RECORD_FILE, run, targetDir, } from "../scripts/install.mjs";
function makeFixturePlugins() {
    const root = mkdtempSync(join(tmpdir(), "ralph-install-plugins-"));
    const pluginDir = join(root, "ralph");
    mkdirSync(join(pluginDir, "skills", "ralph-loop"), { recursive: true });
    mkdirSync(join(pluginDir, ".generated", "codex"), { recursive: true });
    mkdirSync(join(pluginDir, ".generated", "opencode"), { recursive: true });
    mkdirSync(join(pluginDir, ".generated", "antigravity"), { recursive: true });
    writeFileSync(join(pluginDir, "skills", "ralph-loop", "SKILL.md"), "---\nname: ralph-loop\ndescription: Run the Ralph loop.\n---\n");
    writeFileSync(join(pluginDir, ".generated", "codex", "planner.toml"), 'name = "planner"\ndescription = "Plans work."\n');
    writeFileSync(join(pluginDir, ".generated", "opencode", "planner.md"), "---\ndescription: Plans work.\nmode: subagent\n---\n\nPlan.\n");
    writeFileSync(join(pluginDir, ".generated", "antigravity", "planner.md"), "---\nname: planner\ndescription: Plans work.\ntools:\n- read_file\n---\n\nPlan.\n");
    return root;
}
void test("codex: generated agents land in agents/ and record is written", () => {
    const pluginsRoot = makeFixturePlugins();
    const dir = mkdtempSync(join(tmpdir(), "ralph-install-codex-"));
    try {
        install("codex", dir, { pluginsRoot });
        assert.ok(existsSync(join(dir, "agents", "planner.toml")));
        const record = JSON.parse(readFileSync(join(dir, RECORD_FILE), "utf8"));
        assert.deepEqual(record, [join("agents", "planner.toml")]);
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});
void test("opencode: installs skills and agents and prunes stale items", () => {
    const pluginsRoot = makeFixturePlugins();
    const dir = mkdtempSync(join(tmpdir(), "ralph-install-opencode-"));
    try {
        mkdirSync(join(dir, "skills", "gone"), { recursive: true });
        writeFileSync(join(dir, "skills", "gone", "SKILL.md"), "old");
        writeFileSync(join(dir, RECORD_FILE), JSON.stringify(["skills/gone"]));
        install("opencode", dir, { pluginsRoot });
        assert.ok(existsSync(join(dir, "skills", "ralph-loop", "SKILL.md")));
        assert.ok(existsSync(join(dir, "agents", "planner.md")));
        assert.ok(!existsSync(join(dir, "skills", "gone")));
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});
void test("antigravity: installs skills and both agent paths and prunes empty agent dirs", () => {
    const pluginsRoot = makeFixturePlugins();
    const dir = mkdtempSync(join(tmpdir(), "ralph-install-antigravity-"));
    try {
        mkdirSync(join(dir, "agents", "gone"), { recursive: true });
        writeFileSync(join(dir, "agents", "gone", "agent.md"), "");
        writeFileSync(join(dir, "agents", "gone.md"), "");
        writeFileSync(join(dir, RECORD_FILE), JSON.stringify(["agents/gone/agent.md", "agents/gone.md"]));
        install("antigravity", dir, { pluginsRoot });
        assert.ok(!existsSync(join(dir, "agents", "gone")));
        assert.ok(!existsSync(join(dir, "agents", "gone.md")));
        assert.ok(existsSync(join(dir, "skills", "ralph-loop", "SKILL.md")));
        assert.ok(existsSync(join(dir, "agents", "planner", "agent.md")));
        assert.ok(existsSync(join(dir, "agents", "planner.md")));
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});
void test("dry-run and --check: dry-run makes no writes; --check verifies installed state", () => {
    const pluginsRoot = makeFixturePlugins();
    const dir = mkdtempSync(join(tmpdir(), "ralph-install-flags-"));
    try {
        const env = { CODEX_HOME: dir };
        assert.equal(run(["--dry-run", "codex"], env, pluginsRoot), true);
        assert.ok(!existsSync(join(dir, RECORD_FILE)));
        assert.ok(!existsSync(join(dir, "agents", "planner.toml")));
        assert.equal(run(["--check", "codex"], env, pluginsRoot), false);
        assert.equal(run(["codex"], env, pluginsRoot), true);
        assert.equal(run(["--check", "codex"], env, pluginsRoot), true);
        rmSync(join(dir, "agents", "planner.toml"));
        assert.equal(run(["--check", "codex"], env, pluginsRoot), false);
        assert.equal(run([], env, pluginsRoot), false);
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});
void test("targetDir and plan: resolve env overrides and reject unknown harnesses", () => {
    assert.equal(targetDir("codex", { CODEX_HOME: "/tmp/cx" }), "/tmp/cx");
    assert.equal(targetDir("opencode", { XDG_CONFIG_HOME: "/tmp/xdg" }), join("/tmp/xdg", "opencode"));
    assert.equal(targetDir("antigravity", { GEMINI_CONFIG_DIR: "/tmp/gem" }), "/tmp/gem");
    assert.throws(() => targetDir("unknown"), /unknown harness/);
    assert.throws(() => plan("unknown"), /unknown harness/);
});
void test("prune ignores path traversal entries in the record file", () => {
    const pluginsRoot = makeFixturePlugins();
    const outer = mkdtempSync(join(tmpdir(), "ralph-install-traversal-"));
    const dir = join(outer, "target");
    mkdirSync(dir, { recursive: true });
    const victim = join(outer, "keep.txt");
    writeFileSync(victim, "keep");
    writeFileSync(join(dir, RECORD_FILE), JSON.stringify(["../keep.txt"]));
    try {
        install("codex", dir, { pluginsRoot });
        assert.ok(existsSync(victim));
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(outer, { recursive: true, force: true });
    }
});
void test("prune ignores '.' and empty entries in the record file instead of wiping target dir", {
    todo: "xfail: install.mts prune must check isInside(dir, join(dir, rel)) instead of only '..'",
}, () => {
    const pluginsRoot = makeFixturePlugins();
    const dir = mkdtempSync(join(tmpdir(), "ralph-install-dot-"));
    try {
        const unrelated = join(dir, "config.toml");
        writeFileSync(unrelated, "keep = true\n");
        writeFileSync(join(dir, RECORD_FILE), JSON.stringify([".", ""]));
        install("codex", dir, { pluginsRoot });
        assert.ok(existsSync(unrelated));
    }
    finally {
        rmSync(pluginsRoot, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});
