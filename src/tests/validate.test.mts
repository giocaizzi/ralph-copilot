import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkMarketplace,
  checkNativeValidator,
  checkPiPackage,
  checkReadme,
  checkRepoSpecificManifests,
  checkRepoVersionSync,
  checkSkillsSelfContained,
  checkVscode,
  Reporter,
  skillDescriptionError,
} from "../scripts/validate.mjs";

void test("skillDescriptionError: 400 characters pass, 401 fail naming the skill and the limit", () => {
  const front = (n: number) => `name: x\ndescription: ${"a".repeat(n)}\n`;
  assert.equal(skillDescriptionError("x", front(400)), null);
  const error = skillDescriptionError("x", front(401));
  assert.match(
    error ?? "",
    /^skills\/x: description is 401 characters, over the 400 limit/,
  );
});

void test("skillDescriptionError: missing frontmatter, no description or invalid YAML return null", () => {
  assert.equal(skillDescriptionError("x", undefined), null);
  assert.equal(skillDescriptionError("x", "name: x\n"), null);
  assert.equal(skillDescriptionError("x", "description: [unclosed\n"), null);
});

void test("checkRepoSpecificManifests: passes for valid manifests and catches bin/, forbidden fields, and drift", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-manifests-"));
  try {
    const pluginDir = join(root, "plugins", "ralph");
    mkdirSync(join(pluginDir, ".claude-plugin"), { recursive: true });
    mkdirSync(join(pluginDir, ".github", "plugin"), { recursive: true });
    mkdirSync(join(pluginDir, ".codex-plugin"), { recursive: true });
    mkdirSync(join(pluginDir, ".antigravity-plugin"), { recursive: true });

    const base = { name: "ralph", version: "2.0.0", description: "Test" };
    writeFileSync(
      join(pluginDir, ".claude-plugin", "plugin.json"),
      JSON.stringify(base),
    );
    writeFileSync(
      join(pluginDir, ".github", "plugin", "plugin.json"),
      JSON.stringify({ ...base, agents: ["./.generated/copilot/"] }),
    );
    writeFileSync(
      join(pluginDir, ".codex-plugin", "plugin.json"),
      JSON.stringify(base),
    );
    writeFileSync(
      join(pluginDir, ".antigravity-plugin", "plugin.json"),
      JSON.stringify(base),
    );

    const okReporter = new Reporter();
    checkRepoSpecificManifests(okReporter, root);
    assert.deepEqual(okReporter.errors, []);

    // Introduce failures across bin/, Claude manifest, Copilot, Codex, Antigravity
    mkdirSync(join(pluginDir, "bin"), { recursive: true });
    writeFileSync(
      join(pluginDir, ".claude-plugin", "plugin.json"),
      JSON.stringify({ ...base, skills: ["./skills"], agents: ["./agents"] }),
    );
    writeFileSync(
      join(pluginDir, ".github", "plugin", "plugin.json"),
      JSON.stringify({ ...base, version: "1.0.0", agents: [] }),
    );
    writeFileSync(
      join(pluginDir, ".codex-plugin", "plugin.json"),
      JSON.stringify({ ...base, version: "1.0.0" }),
    );
    writeFileSync(
      join(pluginDir, ".antigravity-plugin", "plugin.json"),
      JSON.stringify({ ...base, version: "1.0.0" }),
    );

    const badReporter = new Reporter();
    checkRepoSpecificManifests(badReporter, root);
    assert.ok(badReporter.errors.some((e) => e.includes("/bin exists")));
    assert.ok(badReporter.errors.some((e) => e.includes("contains `skills`")));
    assert.ok(badReporter.errors.some((e) => e.includes("contains `agents`")));
    assert.ok(
      badReporter.errors.some((e) =>
        e.includes(".github/plugin/plugin.json: version drift"),
      ),
    );
    assert.ok(
      badReporter.errors.some((e) =>
        e.includes(".codex-plugin/plugin.json: version drift"),
      ),
    );
    assert.ok(
      badReporter.errors.some((e) =>
        e.includes(".antigravity-plugin/plugin.json: version drift"),
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkMarketplace and checkRepoVersionSync: verify sync and flag drift", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-market-"));
  try {
    mkdirSync(join(root, ".claude-plugin"), { recursive: true });
    mkdirSync(join(root, "plugins", "ralph", ".claude-plugin"), {
      recursive: true,
    });
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name: "ralph-copilot", version: "2.0.0" }),
    );
    writeFileSync(
      join(root, "plugins", "ralph", ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "ralph", version: "2.0.0" }),
    );
    writeFileSync(
      join(root, ".claude-plugin", "marketplace.json"),
      JSON.stringify({
        name: "ralph-copilot",
        metadata: { version: "2.0.0" },
        plugins: [
          { name: "ralph", source: "./plugins/ralph", version: "2.0.0" },
        ],
      }),
    );

    const ok = new Reporter();
    checkMarketplace(ok, root);
    checkRepoVersionSync(ok, root);
    assert.deepEqual(ok.errors, []);

    writeFileSync(
      join(root, ".claude-plugin", "marketplace.json"),
      JSON.stringify({
        name: "ralph-copilot",
        metadata: { version: "1.9.0" },
        plugins: [
          { name: "ralph", source: "./wrong/ralph", version: "1.9.0" },
          { name: "ghost", source: "./plugins/ghost", version: "1.0.0" },
        ],
      }),
    );
    const bad = new Reporter();
    checkMarketplace(bad, root);
    checkRepoVersionSync(bad, root);
    assert.ok(bad.errors.some((e) => e.includes("ghost")));
    assert.ok(bad.errors.some((e) => e.includes("version drift for 'ralph'")));
    assert.ok(bad.errors.some((e) => e.includes("marketplace source")));
    assert.ok(bad.errors.some((e) => e.includes("repo version drift")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkVscode: validates skill frontmatter, kebab-case name, and shadow manifests", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-vscode-"));
  try {
    const skillDir = join(root, "plugins", "ralph", "skills", "ralph-loop");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      join(skillDir, "SKILL.md"),
      "---\nname: ralph-loop\ndescription: Autonomous loop.\n---\n\nBody.\n",
    );

    const ok = new Reporter();
    checkVscode(ok, root);
    assert.deepEqual(ok.errors, []);

    writeFileSync(join(root, "plugins", "ralph", "plugin.json"), "{}");
    writeFileSync(
      join(skillDir, "SKILL.md"),
      "---\nname: WrongName\ndescription: [unclosed\n---\n",
    );

    const bad = new Reporter();
    checkVscode(bad, root);
    assert.ok(bad.errors.some((e) => e.includes("plugin.json exists")));
    assert.ok(
      bad.errors.some((e) => e.includes("frontmatter is not valid YAML")),
    );
    assert.ok(
      bad.errors.some((e) => e.includes("must be kebab-case and equal")),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkPiPackage: requires pi.skills glob and rejects root plugin.json", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-pi-"));
  try {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ pi: { skills: ["./plugins/*/skills"] } }),
    );
    const ok = new Reporter();
    checkPiPackage(ok, root);
    assert.deepEqual(ok.errors, []);

    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ pi: { skills: [] } }),
    );
    writeFileSync(join(root, "plugin.json"), "{}");
    const bad = new Reporter();
    checkPiPackage(bad, root);
    assert.ok(bad.errors.some((e) => e.includes("root plugin.json")));
    assert.ok(bad.errors.some((e) => e.includes("pi.skills must be")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkSkillsSelfContained: flags pointers to repo docs/ and ignores external links", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-docs-"));
  try {
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "docs", "guide.md"), "# Guide\n");
    const skillDir = join(root, "plugins", "ralph", "skills", "ralph-loop");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      join(skillDir, "SKILL.md"),
      "See https://github.com/giocaizzi/ralph-copilot/blob/main/docs/guide.md\n",
    );

    const ok = new Reporter();
    checkSkillsSelfContained(ok, root);
    assert.deepEqual(ok.errors, []);

    writeFileSync(
      join(skillDir, "SKILL.md"),
      "See ../docs/guide.md and docs/guide.md\n",
    );
    const bad = new Reporter();
    checkSkillsSelfContained(bad, root);
    assert.equal(bad.errors.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkReadme: checks root plugin links and plugin README skill/agent entries", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-readme-"));
  try {
    const pluginDir = join(root, "plugins", "ralph");
    mkdirSync(join(pluginDir, "skills", "ralph-loop"), { recursive: true });
    mkdirSync(join(pluginDir, "agents"), { recursive: true });
    writeFileSync(join(pluginDir, "agents", "executor.md"), "");
    writeFileSync(
      join(root, "README.md"),
      "Plugin `ralph`: [README](plugins/ralph/README.md)\n",
    );
    writeFileSync(
      join(pluginDir, "README.md"),
      "Skills: `ralph-loop`\nAgents: `executor`\n",
    );

    const ok = new Reporter();
    checkReadme(ok, root);
    assert.deepEqual(ok.errors, []);

    writeFileSync(join(root, "README.md"), "No plugins mentioned\n");
    writeFileSync(join(pluginDir, "README.md"), "Empty\n");
    const bad = new Reporter();
    checkReadme(bad, root);
    assert.ok(bad.errors.some((e) => e.includes("missing plugin entry")));
    assert.ok(bad.errors.some((e) => e.includes("missing row for skill")));
    assert.ok(bad.errors.some((e) => e.includes("missing row for agent")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test("checkNativeValidator: skips cleanly without failing when claude is not on PATH", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-validate-native-"));
  try {
    const r = new Reporter();
    checkNativeValidator(r, root, { PATH: "" });
    assert.deepEqual(r.errors, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

void test(
  "checkMarketplace: reports invalid plugin.json via Reporter instead of throwing",
  {
    todo: "xfail: validate.mts checkMarketplace calls loadJson(manifestPath) without try/catch",
  },
  () => {
    const root = mkdtempSync(join(tmpdir(), "ralph-validate-bad-plugin-"));
    try {
      mkdirSync(join(root, ".claude-plugin"), { recursive: true });
      mkdirSync(join(root, "plugins", "ralph", ".claude-plugin"), {
        recursive: true,
      });
      writeFileSync(
        join(root, "plugins", "ralph", ".claude-plugin", "plugin.json"),
        "{invalid json",
      );
      writeFileSync(
        join(root, ".claude-plugin", "marketplace.json"),
        JSON.stringify({
          name: "ralph-copilot",
          plugins: [
            { name: "ralph", source: "./plugins/ralph", version: "2.0.0" },
          ],
        }),
      );
      const r = new Reporter();
      assert.doesNotThrow(() => {
        checkMarketplace(r, root);
      });
      assert.ok(r.errors.some((e) => e.includes("invalid JSON")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

void test(
  "checkSkillsSelfContained: flags ./docs/ relative pointers as well as docs/ and ../docs/",
  {
    todo: "xfail: validate.mts DOCS_POINTER negative lookbehind skips ./docs/ pointers",
  },
  () => {
    const root = mkdtempSync(join(tmpdir(), "ralph-validate-dot-docs-"));
    try {
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "guide.md"), "# Guide\n");
      const skillDir = join(root, "plugins", "ralph", "skills", "ralph-loop");
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, "SKILL.md"),
        "See [guide](./docs/guide.md)\n",
      );
      const bad = new Reporter();
      checkSkillsSelfContained(bad, root);
      assert.equal(bad.errors.length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
