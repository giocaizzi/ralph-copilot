import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run as buildRun } from "../scripts/build_agents.mjs";
import {
  deliveries,
  gaps,
  inventory,
  skillGaps,
  tierGaps,
  tiers,
  type AgentTierDef,
  type Deliveries,
  type Inventory,
} from "../scripts/parity.mjs";

const all = (skills: string[], agents: string[]): Deliveries => ({
  claude: { skills: new Set(skills), agents: new Set(agents) },
  copilot: { skills: new Set(skills), agents: new Set(agents) },
  codex: { skills: new Set(skills), agents: new Set(agents) },
  opencode: { skills: new Set(skills), agents: new Set(agents) },
  pi: { skills: new Set(skills), agents: new Set() },
  omp: { skills: new Set(skills), agents: new Set(agents) },
  antigravity: { skills: new Set(skills), agents: new Set(agents) },
});

const sampleInv: Inventory = {
  skills: [{ plugin: "ralph", name: "ralph-loop" }],
  agents: [{ plugin: "ralph", name: "ralph-executor" }],
};

void test("this repo: every skill and agent reaches every harness at one tier with skills", () => {
  const found = inventory();
  assert.deepEqual(gaps(found, deliveries()), []);
  assert.deepEqual(tierGaps(tiers(found)), []);
  assert.deepEqual(skillGaps(found), []);
});

void test("a full delivery has no gaps (pi checks skills only)", () => {
  assert.deepEqual(
    gaps(sampleInv, all(["ralph-loop"], ["ralph-executor"])),
    [],
  );
});

void test("a skill one harness misses is reported for that harness only", () => {
  const d = all(["ralph-loop"], ["ralph-executor"]);
  d.pi.skills.delete("ralph-loop");
  assert.deepEqual(gaps(sampleInv, d), [
    "skill ralph:ralph-loop: not delivered to pi",
  ]);
});

void test("an agent missed by an agent harness is reported", () => {
  const d = all(["ralph-loop"], ["ralph-executor"]);
  d.antigravity.agents.clear();
  assert.deepEqual(gaps(sampleInv, d), [
    "agent ralph:ralph-executor: not delivered to antigravity",
  ]);
});

void test("a harness with no delivery at all reports everything it must receive", () => {
  const d: Partial<Deliveries> = all(["ralph-loop"], ["ralph-executor"]);
  delete d.codex;
  assert.equal(
    gaps(sampleInv, d).filter((g) => g.endsWith("to codex")).length,
    2,
  );
});

void test("duplicate skill names across two plugins are reported", () => {
  const dup: Inventory = {
    skills: [
      { plugin: "ralph", name: "ralph-loop" },
      { plugin: "other", name: "ralph-loop" },
    ],
    agents: [],
  };
  const firstGap = gaps(dup, all(["ralph-loop"], []))[0] ?? "";
  assert.match(firstGap, /skill ralph-loop: in both ralph and other/);
});

const def = (over: Partial<AgentTierDef> = {}): AgentTierDef => ({
  plugin: "ralph",
  name: "ralph-executor",
  claude: { model: "sonnet", effort: "medium" },
  codex: { effort: "medium" },
  copilot: {},
  opencode: {},
  antigravity: {},
  ...over,
});

void test("a model pinned outside Claude is a tier mismatch", () => {
  assert.deepEqual(tierGaps([def({ copilot: { model: "sonnet" } })]), [
    "agent ralph:ralph-executor: copilot pins model sonnet; leave it to the session so the tier matches Claude's sonnet",
  ]);
  assert.deepEqual(tierGaps([def({ antigravity: { model: "gemini" } })]), [
    "agent ralph:ralph-executor: antigravity pins model gemini; leave it to the session so the tier matches Claude's sonnet",
  ]);
});

void test("Claude and Codex effort must agree", () => {
  assert.deepEqual(tierGaps([def()]), []);
  assert.deepEqual(tierGaps([def({ codex: {} })]), [
    "agent ralph:ralph-executor: effort medium in Claude but unset in Codex",
  ]);
});

void test("fixture repo: build_agents + parity checks pass end to end and detect missing skill tools", () => {
  const root = mkdtempSync(join(tmpdir(), "ralph-parity-"));
  try {
    const pluginDir = join(root, "plugins", "ralph");
    mkdirSync(join(root, ".claude-plugin"), { recursive: true });
    mkdirSync(join(pluginDir, ".claude-plugin"), { recursive: true });
    mkdirSync(join(pluginDir, "skills", "ralph-loop"), { recursive: true });
    mkdirSync(join(pluginDir, "agents"), { recursive: true });

    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "ralph-copilot",
        version: "2.0.0",
        pi: { skills: ["./plugins/*/skills"] },
      }),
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
    writeFileSync(
      join(pluginDir, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "ralph", version: "2.0.0", description: "Test" }),
    );
    writeFileSync(
      join(pluginDir, "skills", "ralph-loop", "SKILL.md"),
      "---\nname: ralph-loop\ndescription: Run loop.\n---\n",
    );
    writeFileSync(
      join(pluginDir, "agents", "executor.md"),
      [
        "---",
        "name: executor",
        "description: Executes tasks.",
        "model: sonnet",
        "effort: medium",
        "tools: Read, Bash, Skill",
        "---",
        "",
        "Run cleanly.",
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(pluginDir, "agents", "executor.yaml"),
      [
        "copilot:",
        "  tools: [read, execute, skill]",
        "codex:",
        "  model_reasoning_effort: medium",
        "",
      ].join("\n"),
    );

    assert.equal(buildRun([], root), true);
    const inv = inventory(root);
    assert.deepEqual(gaps(inv, deliveries(root)), []);
    assert.deepEqual(tierGaps(tiers(inv, root)), []);
    assert.deepEqual(skillGaps(inv, root), []);

    // Break skill access across all three harnesses checked by skillGaps
    writeFileSync(
      join(pluginDir, "agents", "executor.md"),
      "---\nname: executor\ndescription: Executes tasks.\ntools: Bash\n---\n\nRun.\n",
    );
    writeFileSync(
      join(pluginDir, "agents", "executor.yaml"),
      "copilot:\n  tools: [execute]\n",
    );
    assert.equal(buildRun([], root), true);
    const missing = skillGaps(inv, root);
    assert.equal(missing.length, 3);
    assert.ok(missing.some((m) => m.includes("missing Skill in Claude tools")));
    assert.ok(
      missing.some((m) => m.includes("missing skill in Copilot tools")),
    );
    assert.ok(
      missing.some((m) => m.includes("missing read_file in Antigravity tools")),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
