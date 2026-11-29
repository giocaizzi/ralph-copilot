#!/usr/bin/env node
// Parity check: every skill and agent this repo authors must reach every supported harness through the repo's own
// packaging, not just exist on disk. Each harness's delivery is read from what it actually consumes: the marketplace
// and per-harness plugin manifests (Claude Code, Copilot CLI, Codex, OMP), scripts/install.mjs's plan (Codex agents,
// opencode, Antigravity) and package.json's `pi` key (pi skills). VS Code reads the Claude format, so the Claude
// delivery covers it (validate.mjs checks its format rules). Usage: node scripts/parity.mjs

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import YAML from "yaml";
import { plan } from "./install.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const HARNESSES = [
  "claude",
  "copilot",
  "codex",
  "opencode",
  "pi",
  "omp",
  "antigravity",
] as const;
export type Harness = (typeof HARNESSES)[number];

// pi loads skills via package.json#pi.skills and has no native agent manifest format without a custom extension.
export const AGENT_HARNESSES = [
  "claude",
  "copilot",
  "codex",
  "opencode",
  "omp",
  "antigravity",
] as const;
export type AgentHarness = (typeof AGENT_HARNESSES)[number];

const AGENT_HARNESS_SET = new Set<Harness>(AGENT_HARNESSES);
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

export interface SkillItem {
  plugin: string;
  name: string;
}

export interface AgentItem {
  plugin: string;
  name: string;
}

export interface Inventory {
  skills: SkillItem[];
  agents: AgentItem[];
}

export interface HarnessDelivery {
  skills: Set<string>;
  agents: Set<string>;
}

export type Deliveries = Record<Harness, HarnessDelivery>;

export interface AgentTierDef {
  plugin: string;
  name: string;
  claude: { model?: string; effort?: string };
  codex: { model?: string; effort?: string };
  copilot: { model?: string };
  opencode: { model?: string };
  antigravity: { model?: string };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const loadJson = (filePath: string): unknown =>
  JSON.parse(readFileSync(filePath, "utf8"));

const dirs = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("."))
        .map((d) => d.name)
        .sort()
    : [];

const files = (dir: string, ext: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(ext))
        .map((f) => f.slice(0, -ext.length))
        .sort()
    : [];

const posix = (p: string): string => p.split(sep).join("/");

function parseFrontmatter(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) {
    return null;
  }
  const content = readFileSync(filePath, "utf8");
  const match = FRONTMATTER_RE.exec(content);
  if (!match?.[1]) {
    return null;
  }
  try {
    const parsed: unknown = YAML.parse(match[1]);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function stringField(
  record: Record<string, unknown> | null,
  key: string,
): string | undefined {
  const val = record?.[key];
  return typeof val === "string" ? val : undefined;
}

function tomlField(filePath: string, key: string): string | undefined {
  if (!existsSync(filePath)) {
    return undefined;
  }
  const match = new RegExp(`^${key}\\s*=\\s*"?([^"\\r\\n]*)"?\\s*$`, "m").exec(
    readFileSync(filePath, "utf8"),
  );
  return match?.[1];
}

function parseTools(raw: unknown): string[] | null {
  if (typeof raw === "string") {
    return raw.split(",").map((t) => t.trim().toLowerCase());
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is string => typeof item === "string")
      .map((t) => t.trim().toLowerCase());
  }
  return null;
}

// What the repo authors: skills (plugins/*/skills/*/SKILL.md) and agents (plugins/*/agents/*.md), each with its plugin.
export function inventory(repoRoot: string = REPO_ROOT): Inventory {
  const plugins = dirs(join(repoRoot, "plugins"));
  const skills = plugins.flatMap((plugin) =>
    dirs(join(repoRoot, "plugins", plugin, "skills"))
      .filter((s) =>
        existsSync(join(repoRoot, "plugins", plugin, "skills", s, "SKILL.md")),
      )
      .map((name) => ({ plugin, name })),
  );
  const agents = plugins.flatMap((plugin) =>
    files(join(repoRoot, "plugins", plugin, "agents"), ".md").map((name) => ({
      plugin,
      name,
    })),
  );
  return { skills, agents };
}

// What each harness receives: harness -> { skills: Set<name>, agents: Set<name> }.
export function deliveries(repoRoot: string = REPO_ROOT): Deliveries {
  const pluginsRoot = join(repoRoot, "plugins");
  const marketPath = join(repoRoot, ".claude-plugin", "marketplace.json");
  const marketRaw = existsSync(marketPath) ? loadJson(marketPath) : null;
  const rawPlugins =
    isRecord(marketRaw) && Array.isArray(marketRaw.plugins)
      ? marketRaw.plugins
      : [];
  const listed = rawPlugins
    .filter((p): p is Record<string, unknown> => isRecord(p))
    .map((p) => p.name)
    .filter((name): name is string => typeof name === "string")
    .filter((p) => existsSync(join(pluginsRoot, p)));

  const skillsOf = (plugins: string[]): string[] =>
    plugins.flatMap((p) =>
      dirs(join(pluginsRoot, p, "skills")).filter((s) =>
        existsSync(join(pluginsRoot, p, "skills", s, "SKILL.md")),
      ),
    );

  const manifest = (
    p: string,
    relPath: string,
  ): Record<string, unknown> | null => {
    const full = join(pluginsRoot, p, relPath);
    if (!existsSync(full)) {
      return null;
    }
    const parsed = loadJson(full);
    return isRecord(parsed) ? parsed : null;
  };

  // Claude Code: marketplace plugins, skills and agents/*.md auto-discovered.
  const claude = {
    skills: new Set(skillsOf(listed)),
    agents: new Set(
      listed.flatMap((p) => files(join(pluginsRoot, p, "agents"), ".md")),
    ),
  };

  // OMP: reads the Claude-format marketplace and each plugin's `.claude-plugin/plugin.json`.
  const ompPlugins = listed.filter(
    (p) => manifest(p, ".claude-plugin/plugin.json") !== null,
  );
  const omp = {
    skills: new Set(skillsOf(ompPlugins)),
    agents: new Set(
      ompPlugins.flatMap((p) => files(join(pluginsRoot, p, "agents"), ".md")),
    ),
  };

  // Copilot CLI: its own manifest, which must point at .generated/copilot/ for the .agent.md files.
  const copilotPlugins = listed.filter(
    (p) => manifest(p, ".github/plugin/plugin.json") !== null,
  );
  const copilot = {
    skills: new Set(skillsOf(copilotPlugins)),
    agents: new Set(
      copilotPlugins
        .filter((p) => {
          const m = manifest(p, ".github/plugin/plugin.json");
          return (
            Array.isArray(m?.agents) &&
            m.agents.includes("./.generated/copilot/")
          );
        })
        .flatMap((p) =>
          files(join(pluginsRoot, p, ".generated", "copilot"), ".agent.md"),
        ),
    ),
  };

  // Codex: plugins (skills) through .codex-plugin/plugin.json; agents as the TOML install.mjs copies.
  const codexAgents = plan("codex", pluginsRoot)
    .filter(([, rel]) => posix(rel).startsWith("agents/"))
    .map(([, rel]) => basename(rel, ".toml"));
  const codex = {
    skills: new Set(
      skillsOf(
        listed.filter((p) => manifest(p, ".codex-plugin/plugin.json") !== null),
      ),
    ),
    agents: new Set(codexAgents),
  };

  // opencode: everything comes from install.mjs, flattened into skills/<name> and agents/<name>.md.
  const opencodeItems = plan("opencode", pluginsRoot).map(([, rel]) =>
    posix(rel),
  );
  const opencode = {
    skills: new Set(
      opencodeItems
        .filter((rel) => rel.startsWith("skills/"))
        .map((rel) => rel.slice("skills/".length)),
    ),
    agents: new Set(
      opencodeItems
        .filter((rel) => rel.startsWith("agents/"))
        .map((rel) => basename(rel, ".md")),
    ),
  };

  // pi: package.json `pi.skills` globs; no native agent manifest format without a custom extension.
  const pkgPath = join(repoRoot, "package.json");
  const pkgRaw = existsSync(pkgPath) ? loadJson(pkgPath) : null;
  const piObj = isRecord(pkgRaw) && isRecord(pkgRaw.pi) ? pkgRaw.pi : {};
  const rawPiSkills = Array.isArray(piObj.skills)
    ? piObj.skills.filter((s): s is string => typeof s === "string")
    : [];
  const glob = (pattern: string): RegExp =>
    new RegExp(
      `^${posix(pattern)
        .replace(/^\.\//, "")
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, "[^/]+")}$`,
    );
  const piSkillDirs = rawPiSkills.map(glob);
  const piPlugins = dirs(pluginsRoot).filter((p) =>
    piSkillDirs.some((re) => re.test(`plugins/${p}/skills`)),
  );
  const pi = {
    skills: new Set(skillsOf(piPlugins)),
    agents: new Set<string>(),
  };

  // Antigravity: skills and agents from install.mjs plan.
  const agyItems = plan("antigravity", pluginsRoot).map(([, rel]) =>
    posix(rel),
  );
  const antigravity = {
    skills: new Set(
      agyItems
        .filter((rel) => rel.startsWith("skills/"))
        .map((rel) => rel.slice("skills/".length)),
    ),
    agents: new Set(
      agyItems
        .filter((rel) => rel.startsWith("agents/") && rel.endsWith("/agent.md"))
        .map((rel) => rel.slice("agents/".length, -"/agent.md".length)),
    ),
  };

  return {
    claude,
    copilot,
    codex,
    opencode,
    pi,
    omp,
    antigravity,
  };
}

// Every skill or agent a harness does not receive, and skill names that clash once opencode and pi flatten them.
// pi loads skills via package.json#pi.skills and has no native agent manifest format, so agents are checked for
// every harness except pi.
export function gaps(
  { skills, agents }: Inventory,
  delivered: Partial<Deliveries>,
): string[] {
  const found: string[] = [];
  const seen = new Map<string, string>();
  for (const s of skills) {
    const prev = seen.get(s.name);
    if (prev !== undefined) {
      found.push(
        `skill ${s.name}: in both ${prev} and ${s.plugin}; opencode and pi install skills by name, so one would shadow the other`,
      );
    }
    seen.set(s.name, s.plugin);
  }
  for (const h of HARNESSES) {
    const d = delivered[h] ?? {
      skills: new Set<string>(),
      agents: new Set<string>(),
    };
    for (const s of skills) {
      if (!d.skills.has(s.name)) {
        found.push(`skill ${s.plugin}:${s.name}: not delivered to ${h}`);
      }
    }
    if (AGENT_HARNESS_SET.has(h)) {
      for (const a of agents) {
        if (!d.agents.has(a.name)) {
          found.push(`agent ${a.plugin}:${a.name}: not delivered to ${h}`);
        }
      }
    }
  }
  return found;
}

// The tier each harness's definition of an agent sets: Claude `model` and `effort`, Codex `model` and
// `model_reasoning_effort`, Copilot, opencode, and Antigravity `model`.
export function tiers(
  { agents }: Inventory,
  repoRoot: string = REPO_ROOT,
): AgentTierDef[] {
  return agents.map(({ plugin, name }) => {
    const dir = join(repoRoot, "plugins", plugin);
    const claudeFm = parseFrontmatter(join(dir, "agents", `${name}.md`));
    const codexPath = join(dir, ".generated", "codex", `${name}.toml`);
    const copilotFm = parseFrontmatter(
      join(dir, ".generated", "copilot", `${name}.agent.md`),
    );
    const opencodeFm = parseFrontmatter(
      join(dir, ".generated", "opencode", `${name}.md`),
    );
    const antigravityFm = parseFrontmatter(
      join(dir, ".generated", "antigravity", `${name}.md`),
    );
    return {
      plugin,
      name,
      claude: {
        model: stringField(claudeFm, "model"),
        effort: stringField(claudeFm, "effort"),
      },
      codex: {
        model: tomlField(codexPath, "model"),
        effort: tomlField(codexPath, "model_reasoning_effort"),
      },
      copilot: {
        model: stringField(copilotFm, "model"),
      },
      opencode: {
        model: stringField(opencodeFm, "model"),
      },
      antigravity: {
        model: stringField(antigravityFm, "model"),
      },
    };
  });
}

// One agent, one tier everywhere. Claude names the tier with its model; the other harnesses take the session's
// model or the user's per-agent settings, so a model pinned in their files would drift from it. Effort is per
// agent in Claude and Codex only, and must agree.
export function tierGaps(defs: AgentTierDef[]): string[] {
  const found: string[] = [];
  const targets: ("codex" | "copilot" | "opencode" | "antigravity")[] = [
    "codex",
    "copilot",
    "opencode",
    "antigravity",
  ];
  for (const d of defs) {
    for (const h of targets) {
      const targetModel = d[h].model;
      if (targetModel !== undefined) {
        found.push(
          `agent ${d.plugin}:${d.name}: ${h} pins model ${targetModel}; leave it to the session so the tier matches Claude's ${d.claude.model ?? "default"}`,
        );
      }
    }
    if (d.claude.effort !== d.codex.effort) {
      found.push(
        `agent ${d.plugin}:${d.name}: effort ${d.claude.effort ?? "unset"} in Claude but ${d.codex.effort ?? "unset"} in Codex`,
      );
    }
  }
  return found;
}

// Every agent authored must have skill access across all harnesses that support it:
// - In Claude Code: Skill in tools (or tools omitted so all tools are inherited).
// - In Copilot CLI: skill in copilot.tools (or tools omitted so all tools are inherited).
// - In Antigravity: read_file in tools (allows reading SKILL.md on demand).
export function skillGaps(
  { agents }: Inventory,
  repoRoot: string = REPO_ROOT,
): string[] {
  const found: string[] = [];
  for (const { plugin, name } of agents) {
    const dir = join(repoRoot, "plugins", plugin);

    const claudeFm = parseFrontmatter(join(dir, "agents", `${name}.md`));
    if (claudeFm && "tools" in claudeFm) {
      const tools = parseTools(claudeFm.tools);
      if (!tools?.includes("skill")) {
        found.push(`agent ${plugin}:${name}: missing Skill in Claude tools`);
      }
    }

    const copilotFm = parseFrontmatter(
      join(dir, ".generated", "copilot", `${name}.agent.md`),
    );
    if (copilotFm && "tools" in copilotFm) {
      const tools = parseTools(copilotFm.tools);
      if (!tools?.includes("skill")) {
        found.push(`agent ${plugin}:${name}: missing skill in Copilot tools`);
      }
    }

    const antigravityFm = parseFrontmatter(
      join(dir, ".generated", "antigravity", `${name}.md`),
    );
    if (antigravityFm && "tools" in antigravityFm) {
      const tools = parseTools(antigravityFm.tools);
      if (!tools?.includes("read_file")) {
        found.push(
          `agent ${plugin}:${name}: missing read_file in Antigravity tools for skill access`,
        );
      }
    }
  }
  return found;
}

export function run(repoRoot: string = REPO_ROOT): boolean {
  const inv = inventory(repoRoot);
  const found = [
    ...gaps(inv, deliveries(repoRoot)),
    ...tierGaps(tiers(inv, repoRoot)),
    ...skillGaps(inv, repoRoot),
  ];
  for (const g of found) {
    console.error(g);
  }
  if (found.length > 0) {
    return false;
  }
  console.log(
    `${String(inv.skills.length)} skills reach ${HARNESSES.join(", ")} and ${String(inv.agents.length)} agents reach ${AGENT_HARNESSES.join(", ")}, each agent at one tier and with skills`,
  );
  return true;
}

export function main(): void {
  const ok = run();
  if (!ok) {
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main();
  } catch (e: unknown) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
