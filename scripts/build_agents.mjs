#!/usr/bin/env node
// Generate the per-harness plugin artifacts.
//
// Agents are authored in place, as the Claude Code file, with an optional sidecar for the other harnesses:
//   plugins/<plugin>/agents/<name>.md      Claude Code agent: frontmatter + system prompt (authored)
//   plugins/<plugin>/agents/<name>.yaml    optional `copilot:`, `codex:`, `opencode:`, `antigravity:` override mappings (authored)
//
// Claude Code and VS Code read agents/*.md as-is. From each one the script writes:
//   plugins/<plugin>/.generated/copilot/<name>.agent.md   Copilot CLI agent: name, description + copilot overrides
//   plugins/<plugin>/.generated/codex/<name>.toml         Codex custom agent, installed by scripts/install.mjs
//   plugins/<plugin>/.generated/opencode/<name>.md        opencode subagent, installed by scripts/install.mjs
//   plugins/<plugin>/.generated/antigravity/<name>.md     Antigravity agent, installed by scripts/install.mjs
//
// The other harnesses get only `name`/`description` from the Claude file: its `tools`, `effort` and `model` are
// Claude values (a `model` names a Claude tier), so they inherit the session's unless their override sets one.
//
// For every plugin in plugins/<plugin>/ with .claude-plugin/plugin.json the script writes:
//   plugins/<plugin>/.github/plugin/plugin.json       Copilot manifest: the Claude one plus
//                                                     `agents: ["./.generated/copilot/"]`.
//   plugins/<plugin>/.codex-plugin/plugin.json        Codex manifest (plus .generated/codex/hooks.json if hooks exist).
//   plugins/<plugin>/.antigravity-plugin/plugin.json  Antigravity manifest with $schema.
//
// Everything generated lives in a dot-folder, so every visible file under plugins/<plugin>/ is authored.
// Copilot files stay out of agents/: Claude loads any *.md there, including *.agent.md.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import YAML from "yaml";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GENERATED = ".generated";
const HARNESS_KEYS = ["copilot", "codex", "opencode", "antigravity"];
const HARNESS_KEY_SET = new Set(HARNESS_KEYS);
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/;
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const CLAUDE_TO_ANTIGRAVITY_TOOLS = {
    read: ["read_file"],
    grep: ["read_file"],
    glob: ["read_file"],
    skill: ["read_file"],
    edit: ["edit_file"],
    multiedit: ["edit_file"],
    write: ["write_file"],
    bash: ["run_command", "manage_task"],
    powershell: ["run_command", "manage_task"],
    websearch: ["search_web"],
    webfetch: ["search_web"],
};
const ALL_ANTIGRAVITY_TOOLS = [
    "read_file",
    "edit_file",
    "write_file",
    "run_command",
    "manage_task",
    "search_web",
];
function mapClaudeToolsToAntigravity(claudeTools) {
    let parsed;
    if (typeof claudeTools === "string") {
        if (!claudeTools.trim()) {
            return [...ALL_ANTIGRAVITY_TOOLS];
        }
        parsed = claudeTools.split(",").map((t) => t.trim().toLowerCase());
    }
    else if (Array.isArray(claudeTools) &&
        claudeTools.length > 0 &&
        claudeTools.every((t) => typeof t === "string")) {
        parsed = claudeTools.map((t) => t.trim().toLowerCase());
    }
    else {
        return [...ALL_ANTIGRAVITY_TOOLS];
    }
    const toolSet = new Set();
    for (const t of parsed) {
        const mapped = CLAUDE_TO_ANTIGRAVITY_TOOLS[t];
        if (mapped) {
            for (const m of mapped) {
                toolSet.add(m);
            }
        }
    }
    return ALL_ANTIGRAVITY_TOOLS.filter((t) => toolSet.has(t));
}
function loadJsonRecord(filePath) {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8"));
    if (!isRecord(parsed)) {
        throw new Error(`${filePath}: expected a JSON object`);
    }
    return parsed;
}
// --------------------------------------------------------------------------- agents
function loadYaml(filePath) {
    if (!existsSync(filePath)) {
        return {};
    }
    const content = readFileSync(filePath, "utf-8");
    const data = YAML.parse(content);
    if (!data) {
        return {};
    }
    if (!isRecord(data)) {
        throw new Error(`${filePath}: expected a YAML mapping, got ${typeof data}`);
    }
    return data;
}
function parse(filePath) {
    const content = readFileSync(filePath, "utf-8");
    const match = FRONTMATTER_RE.exec(content);
    if (!match?.[1] || match[2] === undefined) {
        throw new Error(`${filePath}: expected YAML frontmatter between --- lines`);
    }
    const fm = YAML.parse(match[1]);
    if (!fm) {
        return [{}, match[2]];
    }
    if (!isRecord(fm)) {
        throw new Error(`${filePath}: frontmatter must be a YAML mapping`);
    }
    return [fm, match[2]];
}
function render(frontmatter, body) {
    const fm = YAML.stringify(frontmatter, {
        indentSeq: false,
        lineWidth: 10000,
    }).trim();
    return `---\n${fm}\n---\n\n${body.trim()}\n`;
}
function renderToml(data) {
    function tomlValue(v) {
        if (typeof v === "boolean") {
            return v ? "true" : "false";
        }
        if (typeof v === "number") {
            return String(v);
        }
        if (typeof v === "string") {
            return JSON.stringify(v);
        }
        if (Array.isArray(v)) {
            return `[${v.map((item) => tomlValue(item)).join(", ")}]`;
        }
        throw new Error(`unsupported TOML value: ${String(v)}`);
    }
    let out = "";
    for (const [k, v] of Object.entries(data)) {
        out += `${k} = ${tomlValue(v)}\n`;
    }
    return out;
}
function dumpJson(data) {
    return (JSON.stringify(data, null, 2).replace(/[^\x00-\x7F]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n");
}
function sync(filePath, content, check, repoRoot) {
    const rel = relative(repoRoot, filePath);
    if (check) {
        if (!existsSync(filePath) || readFileSync(filePath, "utf-8") !== content) {
            console.error(`  OUT OF SYNC: ${rel}`);
            return false;
        }
        return true;
    }
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, content, "utf-8");
    console.log(`  written: ${rel}`);
    return true;
}
export function buildAgent(agentPath, check, repoRoot = REPO_ROOT) {
    const name = basename(agentPath, ".md");
    const rel = relative(repoRoot, agentPath);
    const [claude, body] = parse(agentPath);
    const yamlPath = agentPath.slice(0, -3) + ".yaml";
    const overrides = loadYaml(yamlPath);
    if (claude.name !== name) {
        const claudeNameRepr = typeof claude.name === "string"
            ? `'${claude.name}'`
            : String(claude.name);
        console.error(`ERROR: ${rel}: \`name\` (${claudeNameRepr}) must match the file name`);
        return false;
    }
    if (!("description" in claude) || typeof claude.description !== "string") {
        console.error(`ERROR: ${rel}: missing required \`description\``);
        return false;
    }
    const unknownKeys = Object.keys(overrides).filter((k) => !HARNESS_KEY_SET.has(k));
    if (unknownKeys.length > 0) {
        unknownKeys.sort();
        const sortedRepr = `[${unknownKeys.map((k) => `'${k}'`).join(", ")}]`;
        console.error(`ERROR: ${relative(repoRoot, yamlPath)}: unknown keys ${sortedRepr}; expected ${HARNESS_KEYS.join(", ")}`);
        return false;
    }
    const copilotOverrides = isRecord(overrides.copilot) ? overrides.copilot : {};
    const codexOverrides = isRecord(overrides.codex) ? overrides.codex : {};
    const opencodeOverrides = isRecord(overrides.opencode)
        ? overrides.opencode
        : {};
    const antigravityOverrides = isRecord(overrides.antigravity)
        ? overrides.antigravity
        : {};
    const base = {
        name,
        description: claude.description,
    };
    const copilotFm = { ...base, ...copilotOverrides };
    const codex = {
        ...base,
        ...codexOverrides,
        developer_instructions: `${body.trim()}\n`,
    };
    const opencodeFm = {
        description: claude.description,
        mode: "subagent",
        ...opencodeOverrides,
    };
    const antigravityTools = "tools" in antigravityOverrides && Array.isArray(antigravityOverrides.tools)
        ? antigravityOverrides.tools
        : mapClaudeToolsToAntigravity(claude.tools);
    const antigravityFm = {
        ...base,
        tools: antigravityTools,
        ...antigravityOverrides,
    };
    const out = join(dirname(dirname(agentPath)), GENERATED);
    const targets = [
        [join(out, "copilot", `${name}.agent.md`), render(copilotFm, body)],
        [join(out, "codex", `${name}.toml`), renderToml(codex)],
        [join(out, "opencode", `${name}.md`), render(opencodeFm, body)],
        [join(out, "antigravity", `${name}.md`), render(antigravityFm, body)],
    ];
    let ok = true;
    for (const [targetPath, content] of targets) {
        if (!sync(targetPath, content, check, repoRoot)) {
            ok = false;
        }
    }
    return ok;
}
// --------------------------------------------------------------------------- manifests
export function buildCodex(pluginDir, check, repoRoot = REPO_ROOT) {
    const manifestPath = join(pluginDir, ".claude-plugin", "plugin.json");
    if (!existsSync(manifestPath)) {
        console.error(`ERROR: ${relative(repoRoot, manifestPath)}: missing (cannot derive Codex manifest)`);
        return false;
    }
    let data = loadJsonRecord(manifestPath);
    const hooksFile = join(pluginDir, "hooks", "hooks.json");
    let ok = true;
    if (existsSync(hooksFile)) {
        const hooks = loadJsonRecord(hooksFile);
        const codexHooks = {};
        for (const [k, v] of Object.entries(hooks)) {
            if (k !== "modules") {
                codexHooks[k] = structuredClone(v);
            }
        }
        const hooksMap = isRecord(codexHooks.hooks)
            ? codexHooks.hooks
            : {};
        codexHooks.hooks = hooksMap;
        for (const [event, groups] of Object.entries(hooksMap)) {
            if (!Array.isArray(groups)) {
                continue;
            }
            for (const group of groups) {
                if (!isRecord(group) || !Array.isArray(group.hooks)) {
                    continue;
                }
                for (const hook of group.hooks) {
                    if (!isRecord(hook)) {
                        continue;
                    }
                    // Codex clamps a SessionEnd hook to 3 s (and warns on every run); ask for what it gives.
                    if (event === "SessionEnd" &&
                        typeof hook.timeout === "number" &&
                        hook.timeout > 3) {
                        hook.timeout = 3;
                    }
                }
            }
        }
        const codexOnly = join(pluginDir, "hooks", "codex-only.json");
        if (existsSync(codexOnly)) {
            const codexOnlyData = loadJsonRecord(codexOnly);
            if (isRecord(codexOnlyData.hooks)) {
                for (const [event, groups] of Object.entries(codexOnlyData.hooks)) {
                    if (!Array.isArray(groups)) {
                        continue;
                    }
                    const existing = hooksMap[event];
                    if (Array.isArray(existing)) {
                        for (const item of groups) {
                            existing.push(structuredClone(item));
                        }
                    }
                    else {
                        hooksMap[event] = structuredClone(groups);
                    }
                }
            }
        }
        ok =
            sync(join(pluginDir, GENERATED, "codex", "hooks.json"), dumpJson(codexHooks), check, repoRoot) && ok;
        data = { ...data, hooks: `./${GENERATED}/codex/hooks.json` };
    }
    return (sync(join(pluginDir, ".codex-plugin", "plugin.json"), dumpJson(data), check, repoRoot) && ok);
}
export function buildCopilotManifest(pluginDir, check, repoRoot = REPO_ROOT) {
    const claudeManifest = join(pluginDir, ".claude-plugin", "plugin.json");
    const copilotManifest = join(pluginDir, ".github", "plugin", "plugin.json");
    if (!existsSync(claudeManifest)) {
        console.error(`ERROR: ${relative(repoRoot, claudeManifest)}: missing (cannot derive Copilot manifest)`);
        return false;
    }
    const data = loadJsonRecord(claudeManifest);
    const copilotData = { ...data, agents: [`./${GENERATED}/copilot/`] };
    return sync(copilotManifest, dumpJson(copilotData), check, repoRoot);
}
export function buildAntigravityManifest(pluginDir, check, repoRoot = REPO_ROOT) {
    const claudeManifest = join(pluginDir, ".claude-plugin", "plugin.json");
    const antigravityManifest = join(pluginDir, ".antigravity-plugin", "plugin.json");
    if (!existsSync(claudeManifest)) {
        console.error(`ERROR: ${relative(repoRoot, claudeManifest)}: missing (cannot derive Antigravity manifest)`);
        return false;
    }
    const data = loadJsonRecord(claudeManifest);
    const antigravityData = {
        $schema: "https://antigravity.google/schemas/v1/plugin.json",
        ...data,
    };
    return sync(antigravityManifest, dumpJson(antigravityData), check, repoRoot);
}
// --------------------------------------------------------------------------- main
function prunePluginGenerated(pluginDir, agentNames, check, repoRoot) {
    const genDir = join(pluginDir, GENERATED);
    if (!existsSync(genDir)) {
        return true;
    }
    const hasHooks = existsSync(join(pluginDir, "hooks", "hooks.json"));
    const expectedByDir = {
        copilot: new Set([...agentNames].map((n) => `${n}.agent.md`)),
        codex: new Set([
            ...[...agentNames].map((n) => `${n}.toml`),
            ...(hasHooks ? ["hooks.json"] : []),
        ]),
        opencode: new Set([...agentNames].map((n) => `${n}.md`)),
        antigravity: new Set([...agentNames].map((n) => `${n}.md`)),
    };
    let ok = true;
    for (const [sub, expected] of Object.entries(expectedByDir)) {
        const subDir = join(genDir, sub);
        if (!existsSync(subDir)) {
            continue;
        }
        for (const entry of readdirSync(subDir, { withFileTypes: true })) {
            if (!expected.has(entry.name)) {
                const fullPath = join(subDir, entry.name);
                const rel = relative(repoRoot, fullPath);
                if (check) {
                    console.error(`  OUT OF SYNC (stale): ${rel}`);
                    ok = false;
                }
                else {
                    rmSync(fullPath, { recursive: true, force: true });
                    console.log(`  removed: ${rel}`);
                }
            }
        }
    }
    return ok;
}
export function run(argv = process.argv.slice(2), repoRoot = REPO_ROOT) {
    const check = argv.includes("--check");
    const pluginsRoot = join(repoRoot, "plugins");
    const pluginEntries = existsSync(pluginsRoot)
        ? readdirSync(pluginsRoot, { withFileTypes: true })
        : [];
    const plugins = pluginEntries
        .filter((d) => d.isDirectory() &&
        !d.name.startsWith(".") &&
        existsSync(join(pluginsRoot, d.name, ".claude-plugin", "plugin.json")))
        .map((d) => join(pluginsRoot, d.name))
        .sort();
    const agents = [];
    const agentsByPlugin = new Map();
    for (const plugin of plugins) {
        const names = new Set();
        const agentsDir = join(plugin, "agents");
        if (existsSync(agentsDir)) {
            const agentFiles = readdirSync(agentsDir, { withFileTypes: true })
                .filter((d) => d.isFile() && d.name.endsWith(".md"))
                .map((d) => {
                names.add(basename(d.name, ".md"));
                return join(agentsDir, d.name);
            });
            agents.push(...agentFiles);
        }
        agentsByPlugin.set(plugin, names);
    }
    agents.sort();
    const verb = check ? "Checking" : "Building";
    const agentNames = agents.map((p) => basename(p, ".md")).join(", ") || "(none)";
    console.log(`${verb} ${String(agents.length)} agent(s): ${agentNames}`);
    let okAgents = true;
    for (const p of agents) {
        if (!buildAgent(p, check, repoRoot)) {
            okAgents = false;
        }
    }
    for (const plugin of plugins) {
        const names = agentsByPlugin.get(plugin) ?? new Set();
        if (!prunePluginGenerated(plugin, names, check, repoRoot)) {
            okAgents = false;
        }
    }
    const pluginNames = plugins.map((p) => basename(p)).join(", ") || "(none)";
    console.log(`${verb} ${String(plugins.length)} Copilot manifest(s): ${pluginNames}`);
    let okManifests = true;
    for (const p of plugins) {
        if (!buildCopilotManifest(p, check, repoRoot)) {
            okManifests = false;
        }
    }
    console.log(`${verb} ${String(plugins.length)} Codex manifest(s)`);
    for (const p of plugins) {
        if (!buildCodex(p, check, repoRoot)) {
            okManifests = false;
        }
    }
    console.log(`${verb} ${String(plugins.length)} Antigravity manifest(s)`);
    for (const p of plugins) {
        if (!buildAntigravityManifest(p, check, repoRoot)) {
            okManifests = false;
        }
    }
    if (!(okAgents && okManifests)) {
        if (check) {
            console.error("\nRun `make build` to regenerate.");
        }
        return false;
    }
    if (check) {
        console.log("All generated files are up to date.");
    }
    return true;
}
export function main(argv = process.argv.slice(2)) {
    const ok = run(argv);
    if (!ok) {
        process.exitCode = 1;
    }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    try {
        main();
    }
    catch (e) {
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
    }
}
