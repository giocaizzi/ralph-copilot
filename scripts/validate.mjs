#!/usr/bin/env node
/**
 * Validate repo invariants for the multi-harness plugin layout.
 *
 * Checks:
 *   1. TypeScript compilation succeeds and every emitted runtime file matches its tracked output.
 *   2. Native `claude plugin validate` passes for every plugin and the marketplace (skipped if `claude` is not on PATH).
 *   3. Repo-specific manifest rules: no bin/, no skills/agents in .claude-plugin/plugin.json, and
 *      .github/plugin/plugin.json, .codex-plugin/plugin.json, .antigravity-plugin/plugin.json exist and match version.
 *   4. marketplace.json lists every plugins/<dir> with matching versions and source paths.
 *   5. Repo version sync: package.json version matches .claude-plugin/marketplace.json#metadata.version.
 *   6. Generated files are in sync with agents/*.md, their .yaml overrides, and manifests (scripts/build_agents.mjs --check).
 *   7. VS Code compatibility: no .plugin/plugin.json or plugin.json inside plugins, valid SKILL.md frontmatter YAML,
 *      kebab-case name matching directory, and description <= 400 characters.
 *   8. pi package: package.json#pi.skills loads all plugin skills and no root plugin.json exists.
 *   9. Parity: every skill and agent reaches every supported harness at one tier with skill access (scripts/parity.mjs).
 *  10. Skills are self-contained: no skill file points at this repo's docs/.
 *  11. Root README links every plugin and each plugin's README lists every skill and agent in backticks.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, } from "node:fs";
import os from "node:os";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import YAML from "yaml";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** The agentskills.io spec budgets about 100 tokens of metadata per skill, and Claude Code's listing budget drops long descriptions first. */
const MAX_SKILL_DESCRIPTION = 400;
const DOCS_POINTER = /(?<![\w/:.-])((?:\.\.?\/)*)docs\/([\w./-]*)/g;
const SKILL_TEXT = new Set([".md", ".mjs", ".sh", ".ps1", ".py"]);
export class Reporter {
    errors = [];
    fail(msg) {
        this.errors.push(msg);
    }
    section(title) {
        console.log(`\n> ${title}`);
    }
    ok(msg) {
        console.log(`  OK ${msg}`);
    }
    skip(msg) {
        console.log(`  ${msg}`);
    }
}
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function repr(val) {
    if (val === undefined || val === null) {
        return "None";
    }
    if (typeof val === "string") {
        return `'${val}'`;
    }
    if (typeof val === "number" || typeof val === "boolean") {
        return String(val);
    }
    if (Array.isArray(val)) {
        return `[${val.map((item) => repr(item)).join(", ")}]`;
    }
    return JSON.stringify(val);
}
function relPosix(from, to) {
    return relative(from, to).replaceAll("\\", "/");
}
function loadJson(filePath) {
    const content = readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(content);
    if (!isRecord(parsed)) {
        throw new Error(`${filePath}: expected a JSON object`);
    }
    return parsed;
}
function which(cmd, env = process.env) {
    const pathEnv = env.PATH ?? "";
    const pathExt = process.platform === "win32"
        ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";")
        : [""];
    const sep = process.platform === "win32" ? ";" : ":";
    for (const dir of pathEnv.split(sep)) {
        if (!dir)
            continue;
        for (const ext of pathExt) {
            const full = join(dir, cmd + ext);
            try {
                if (existsSync(full) && statSync(full).isFile()) {
                    return full;
                }
            }
            catch {
                // ignore
            }
        }
    }
    return null;
}
function discoverPlugins(repoRoot) {
    const pluginsRoot = join(repoRoot, "plugins");
    if (!existsSync(pluginsRoot)) {
        return [];
    }
    return readdirSync(pluginsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => join(pluginsRoot, entry.name))
        .sort();
}
function findFilesRecursive(dir, predicate) {
    if (!existsSync(dir)) {
        return [];
    }
    const results = [];
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...findFilesRecursive(fullPath, predicate));
        }
        else if (entry.isFile() && predicate(fullPath)) {
            results.push(fullPath);
        }
    }
    return results;
}
function runClaudeValidate(target, repoRoot) {
    const result = spawnSync("claude", ["plugin", "validate", target], {
        cwd: repoRoot,
        encoding: "utf-8",
    });
    if (result.error) {
        return [false, result.error.message];
    }
    return [result.status === 0, (result.stdout + result.stderr).trim()];
}
export function checkNativeValidator(r, repoRoot = REPO_ROOT, env = process.env) {
    r.section("Native `claude plugin validate`");
    if (!which("claude", env)) {
        r.skip("skipped (claude CLI not installed)");
        return;
    }
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const [ok, output] = runClaudeValidate(pluginDir, repoRoot);
        const label = relPosix(repoRoot, pluginDir);
        if (!ok) {
            r.fail(`${label}: native validator failed\n${output}`);
        }
        else {
            r.ok(label);
        }
    }
    const marketplace = join(repoRoot, ".claude-plugin", "marketplace.json");
    const [ok, output] = runClaudeValidate(marketplace, repoRoot);
    const label = relPosix(repoRoot, marketplace);
    if (!ok) {
        r.fail(`${label}: native validator failed\n${output}`);
    }
    else {
        r.ok(label);
    }
}
export function checkRepoSpecificManifests(r, repoRoot = REPO_ROOT) {
    r.section("Repo-specific manifest rules (Copilot, Codex, Antigravity + auto-discovery)");
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const pluginName = basename(pluginDir);
        let pluginOk = true;
        const binDir = join(pluginDir, "bin");
        if (existsSync(binDir)) {
            r.fail(`${relPosix(repoRoot, pluginDir)}/bin exists: plugins must not ship a bin/ directory`);
            pluginOk = false;
        }
        const manifest = join(pluginDir, ".claude-plugin", "plugin.json");
        const rel = relPosix(repoRoot, manifest);
        if (!existsSync(manifest)) {
            r.fail(`${rel}: missing`);
            continue;
        }
        let data;
        try {
            data = loadJson(manifest);
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            r.fail(`${rel}: invalid JSON: ${msg}`);
            continue;
        }
        if ("skills" in data) {
            r.fail(`${rel}: contains \`skills\` field - Claude Code rejects this; remove it (auto-discovery works for all harnesses)`);
            pluginOk = false;
        }
        if ("agents" in data) {
            r.fail(`${rel}: contains \`agents\` field - Claude Code reads this manifest; it must auto-discover the agents/ dir. The \`agents\` override belongs in .github/plugin/plugin.json (Copilot).`);
            pluginOk = false;
        }
        const copilotManifest = join(pluginDir, ".github", "plugin", "plugin.json");
        const crel = relPosix(repoRoot, copilotManifest);
        if (!existsSync(copilotManifest)) {
            r.fail(`${crel}: missing - Copilot CLI needs this manifest (run \`make build\`)`);
            pluginOk = false;
        }
        else {
            try {
                const cdata = loadJson(copilotManifest);
                if (cdata.version !== data.version) {
                    r.fail(`${crel}: version drift vs .claude-plugin/plugin.json (${repr(cdata.version)} vs ${repr(data.version)}) - run \`make build\``);
                    pluginOk = false;
                }
                const cAgents = cdata.agents;
                const hasCopilotAgents = Array.isArray(cAgents) &&
                    cAgents.length === 1 &&
                    cAgents[0] === "./.generated/copilot/";
                if (!hasCopilotAgents) {
                    r.fail(`${crel}: must contain \`"agents": ["./.generated/copilot/"]\` so Copilot CLI scans .generated/copilot/ (got ${repr(cdata.agents)})`);
                    pluginOk = false;
                }
            }
            catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                r.fail(`${crel}: invalid JSON: ${msg}`);
                pluginOk = false;
            }
        }
        const codexManifest = join(pluginDir, ".codex-plugin", "plugin.json");
        const xrel = relPosix(repoRoot, codexManifest);
        if (!existsSync(codexManifest)) {
            r.fail(`${xrel}: missing - Codex needs this manifest (run \`make build\`)`);
            pluginOk = false;
        }
        else {
            try {
                const xdata = loadJson(codexManifest);
                if (xdata.version !== data.version) {
                    r.fail(`${xrel}: version drift vs .claude-plugin/plugin.json (${repr(xdata.version)} vs ${repr(data.version)}) - run \`make build\``);
                    pluginOk = false;
                }
            }
            catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                r.fail(`${xrel}: invalid JSON: ${msg}`);
                pluginOk = false;
            }
        }
        const antigravityManifest = join(pluginDir, ".antigravity-plugin", "plugin.json");
        const arel = relPosix(repoRoot, antigravityManifest);
        if (!existsSync(antigravityManifest)) {
            r.fail(`${arel}: missing - Antigravity needs this manifest (run \`make build\`)`);
            pluginOk = false;
        }
        else {
            try {
                const adata = loadJson(antigravityManifest);
                if (adata.version !== data.version) {
                    r.fail(`${arel}: version drift vs .claude-plugin/plugin.json (${repr(adata.version)} vs ${repr(data.version)}) - run \`make build\``);
                    pluginOk = false;
                }
            }
            catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                r.fail(`${arel}: invalid JSON: ${msg}`);
                pluginOk = false;
            }
        }
        if (pluginOk) {
            r.ok(`${pluginName} (Claude + Copilot + Codex + Antigravity manifests)`);
        }
    }
}
export function checkMarketplace(r, repoRoot = REPO_ROOT) {
    r.section("Marketplace <-> plugins sync");
    const marketplace = join(repoRoot, ".claude-plugin", "marketplace.json");
    if (!existsSync(marketplace)) {
        r.fail(`${relPosix(repoRoot, marketplace)}: missing`);
        return;
    }
    let market;
    try {
        market = loadJson(marketplace);
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        r.fail(`${relPosix(repoRoot, marketplace)}: invalid JSON: ${msg}`);
        return;
    }
    const rawPlugins = Array.isArray(market.plugins) ? market.plugins : [];
    const listed = new Map();
    for (const p of rawPlugins) {
        if (isRecord(p) && typeof p.name === "string") {
            listed.set(p.name, p);
        }
    }
    const onDiskPlugins = discoverPlugins(repoRoot).map((p) => basename(p));
    const onDisk = new Set(onDiskPlugins);
    for (const name of onDisk) {
        if (!listed.has(name)) {
            r.fail(`plugin ${repr(name)} exists on disk but is not in marketplace.json`);
        }
    }
    for (const name of listed.keys()) {
        if (!onDisk.has(name)) {
            r.fail(`marketplace.json lists ${repr(name)} but plugins/${name}/ does not exist`);
        }
    }
    for (const name of onDisk) {
        const entry = listed.get(name);
        if (!entry)
            continue;
        const manifestPath = join(repoRoot, "plugins", name, ".claude-plugin", "plugin.json");
        if (!existsSync(manifestPath)) {
            continue;
        }
        let manifest;
        try {
            manifest = loadJson(manifestPath);
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            r.fail(`${relPosix(repoRoot, manifestPath)}: invalid JSON: ${msg}`);
            continue;
        }
        if (entry.version !== manifest.version) {
            r.fail(`version drift for ${repr(name)}: marketplace.json=${repr(entry.version)} vs plugin.json=${repr(manifest.version)}`);
        }
        const expectedSource = `./plugins/${name}`;
        const actualSource = entry.source;
        if (actualSource !== expectedSource && actualSource !== `plugins/${name}`) {
            r.fail(`${repr(name)}: marketplace source ${repr(actualSource)} should be ${repr(expectedSource)}`);
        }
        r.ok(`${name} @ ${String(manifest.version)}`);
    }
}
export function checkRepoVersionSync(r, repoRoot = REPO_ROOT) {
    r.section("Repo version sync");
    const packageJson = join(repoRoot, "package.json");
    if (!existsSync(packageJson)) {
        r.fail(`${relPosix(repoRoot, packageJson)}: missing`);
        return;
    }
    let pkg;
    try {
        pkg = loadJson(packageJson);
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        r.fail(`${relPosix(repoRoot, packageJson)}: invalid JSON: ${msg}`);
        return;
    }
    const marketplace = join(repoRoot, ".claude-plugin", "marketplace.json");
    let market;
    try {
        market = loadJson(marketplace);
    }
    catch {
        return;
    }
    const pkgVersion = pkg.version;
    const metadata = isRecord(market.metadata) ? market.metadata : {};
    const marketplaceVersion = metadata.version;
    if (pkgVersion !== marketplaceVersion) {
        r.fail("repo version drift: " +
            `package.json=${repr(pkgVersion)} vs ` +
            `.claude-plugin/marketplace.json metadata.version=${repr(marketplaceVersion)}`);
        return;
    }
    r.ok(`package.json matches marketplace metadata (${String(pkgVersion)})`);
}
export function checkReadme(r, repoRoot = REPO_ROOT) {
    r.section("Root README <-> plugins sync");
    const readmePath = join(repoRoot, "README.md");
    if (!existsSync(readmePath)) {
        r.fail("README.md: missing");
        return;
    }
    const text = readFileSync(readmePath, "utf-8");
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const name = basename(pluginDir);
        if (!text.includes(`\`${name}\``)) {
            r.fail(`README.md missing plugin entry for \`${name}\``);
            continue;
        }
        if (!text.includes(`plugins/${name}/README.md`)) {
            r.fail(`README.md must link to plugins/${name}/README.md`);
            continue;
        }
        r.ok(`root -> ${name}`);
    }
    r.section("Per-plugin README <-> skills/agents sync");
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const pluginName = basename(pluginDir);
        const readme = join(pluginDir, "README.md");
        const rel = relPosix(repoRoot, readme);
        if (!existsSync(readme)) {
            r.fail(`${rel}: missing - every plugin must ship a README.md`);
            continue;
        }
        const ptext = readFileSync(readme, "utf-8");
        const skillsDir = join(pluginDir, "skills");
        if (existsSync(skillsDir)) {
            const skills = readdirSync(skillsDir, { withFileTypes: true })
                .filter((entry) => entry.isDirectory())
                .map((entry) => entry.name)
                .sort();
            for (const skill of skills) {
                if (!ptext.includes(`\`${skill}\``)) {
                    r.fail(`${rel}: missing row for skill \`${skill}\``);
                }
                else {
                    r.ok(`${pluginName}/README.md -> skill ${skill}`);
                }
            }
        }
        const agentsDir = join(pluginDir, "agents");
        if (existsSync(agentsDir)) {
            const agentFiles = readdirSync(agentsDir, { withFileTypes: true })
                .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
                .map((entry) => entry.name)
                .sort();
            for (const agentFile of agentFiles) {
                const agent = agentFile.slice(0, -3);
                if (!ptext.includes(`\`${agent}\``)) {
                    r.fail(`${rel}: missing row for agent \`${agent}\``);
                }
                else {
                    r.ok(`${pluginName}/README.md -> agent ${agent}`);
                }
            }
        }
    }
}
/** The error for a skill whose frontmatter description is over the limit, else null (invalid YAML is reported elsewhere). */
export function skillDescriptionError(skillDir, front) {
    if (front === undefined)
        return null;
    let parsed;
    try {
        parsed = YAML.parse(front);
    }
    catch {
        return null;
    }
    const description = isRecord(parsed) ? parsed.description : undefined;
    if (typeof description !== "string" ||
        description.length <= MAX_SKILL_DESCRIPTION) {
        return null;
    }
    return `skills/${skillDir}: description is ${String(description.length)} characters, over the ${String(MAX_SKILL_DESCRIPTION)} limit; Claude Code drops long descriptions from its skill listing`;
}
export function checkVscode(r, repoRoot = REPO_ROOT) {
    r.section("VS Code agent-plugin compatibility");
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const errors = [];
        for (const shadow of [".plugin/plugin.json", "plugin.json"]) {
            if (existsSync(join(pluginDir, shadow))) {
                errors.push(`${shadow} exists: VS Code would read it instead of .claude-plugin/plugin.json`);
            }
        }
        const skillsDir = join(pluginDir, "skills");
        if (existsSync(skillsDir)) {
            const skillDirs = readdirSync(skillsDir, { withFileTypes: true })
                .filter((entry) => entry.isDirectory())
                .map((entry) => entry.name)
                .sort();
            for (const skillDir of skillDirs) {
                const skillMd = join(skillsDir, skillDir, "SKILL.md");
                if (!existsSync(skillMd))
                    continue;
                const text = readFileSync(skillMd, "utf-8");
                const frontMatch = FRONTMATTER_RE.exec(text);
                const front = frontMatch?.[1];
                let parsedFront = null;
                if (front === undefined) {
                    errors.push(`skills/${skillDir}: missing YAML frontmatter between --- lines`);
                }
                else {
                    try {
                        parsedFront = YAML.parse(front);
                    }
                    catch (exc) {
                        const firstLine = exc instanceof Error
                            ? (exc.message.split(/\r?\n/)[0] ?? "")
                            : String(exc);
                        errors.push(`skills/${skillDir}: frontmatter is not valid YAML (${firstLine}); quote the value`);
                    }
                }
                const descriptionError = skillDescriptionError(skillDir, front);
                if (descriptionError !== null)
                    errors.push(descriptionError);
                const name = isRecord(parsedFront) && typeof parsedFront.name === "string"
                    ? parsedFront.name
                    : undefined;
                if (name === undefined || name !== skillDir || !KEBAB.test(name)) {
                    errors.push(`skills/${skillDir}: name ${repr(name)} must be kebab-case and equal the directory`);
                }
            }
        }
        for (const e of errors) {
            r.fail(`${relPosix(repoRoot, pluginDir)}: ${e}`);
        }
        if (errors.length === 0) {
            r.ok(basename(pluginDir));
        }
    }
}
export function checkBuildSync(r, repoRoot = REPO_ROOT) {
    r.section("Generated files <-> agents/*.md and manifests");
    const buildScript = join(repoRoot, "scripts", "build_agents.mjs");
    const result = spawnSync(process.execPath, [buildScript, "--check"], {
        cwd: repoRoot,
        encoding: "utf-8",
    });
    if (result.status !== 0) {
        const combined = result.stdout + result.stderr;
        for (const line of combined.split(/\r?\n/)) {
            if (line.trim().length > 0) {
                r.fail(line);
            }
        }
    }
    else {
        r.ok("all agents and manifests in sync");
    }
}
export function checkPiPackage(r, repoRoot = REPO_ROOT) {
    r.section("pi package (root package.json)");
    let ok = true;
    if (existsSync(join(repoRoot, "plugin.json"))) {
        r.fail("plugin.json: a root plugin.json must not exist (OMP, Copilot and VS Code would read it instead of the per-harness manifests)");
        ok = false;
    }
    const pkgPath = join(repoRoot, "package.json");
    if (!existsSync(pkgPath)) {
        r.fail("package.json: missing (pi installs the repo from it)");
        return;
    }
    let pkg;
    try {
        pkg = loadJson(pkgPath);
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        r.fail(`package.json: invalid JSON: ${msg}`);
        return;
    }
    const pi = isRecord(pkg.pi) ? pkg.pi : {};
    const skills = pi.skills;
    const hasPiSkills = Array.isArray(skills) &&
        skills.length === 1 &&
        skills[0] === "./plugins/*/skills";
    if (!hasPiSkills) {
        r.fail('package.json: pi.skills must be ["./plugins/*/skills"] so every plugin\'s skills load');
        ok = false;
    }
    if (ok) {
        r.ok("pi package loads all plugin skills and no root plugin.json exists");
    }
}
export function checkSkillsSelfContained(r, repoRoot = REPO_ROOT) {
    r.section("Skills are self-contained (no pointer to this repo's docs/)");
    let found = 0;
    const paths = [];
    for (const pluginDir of discoverPlugins(repoRoot)) {
        const skillsDir = join(pluginDir, "skills");
        if (existsSync(skillsDir)) {
            paths.push(...findFilesRecursive(skillsDir, (p) => SKILL_TEXT.has(extname(p))));
        }
    }
    paths.sort();
    for (const filePath of paths) {
        const lines = readFileSync(filePath, "utf-8").split(/\r?\n/);
        for (let n = 1; n <= lines.length; n++) {
            const line = lines[n - 1] ?? "";
            for (const m of line.matchAll(DOCS_POINTER)) {
                const prefix = m[1] ?? "";
                const rawName = m[2] ?? "";
                const name = rawName.replace(/[./]+$/, "");
                const docPath = join(repoRoot, "docs", name);
                let isFile = false;
                try {
                    isFile =
                        name.length > 0 &&
                            existsSync(docPath) &&
                            statSync(docPath).isFile();
                }
                catch {
                    isFile = false;
                }
                if (prefix.length > 0 || isFile) {
                    found++;
                    const rel = relPosix(repoRoot, filePath);
                    r.fail(`${rel}:${String(n)}: points at docs/${name}; move what the skill needs into its references/, or link https://github.com/giocaizzi/ralph-copilot/blob/main/docs/${name}`);
                }
            }
        }
    }
    if (found === 0) {
        r.ok("no skill file points at docs/");
    }
}
export function checkParity(r, repoRoot = REPO_ROOT) {
    r.section("Parity: every skill and agent reaches every harness");
    const parityScript = join(repoRoot, "scripts", "parity.mjs");
    const result = spawnSync(process.execPath, [parityScript], {
        cwd: repoRoot,
        encoding: "utf-8",
    });
    if (result.status !== 0) {
        const combined = result.stdout + result.stderr;
        for (const line of combined.split(/\r?\n/)) {
            if (line.trim().length > 0) {
                r.fail(line);
            }
        }
    }
    else {
        r.ok(result.stdout.trim());
    }
}
export function checkTypescriptSync(r, repoRoot = REPO_ROOT) {
    r.section("TypeScript sources <-> emitted runtime files");
    const compiler = join(repoRoot, "node_modules", "typescript", "bin", "tsc");
    if (!existsSync(compiler) || !statSync(compiler).isFile()) {
        r.fail("TypeScript compiler or Node.js missing - run `npm ci` before validation");
        return;
    }
    const temporary = mkdtempSync(join(os.tmpdir(), "ralph-copilot-typescript-"));
    try {
        const result = spawnSync(process.execPath, [compiler, "--project", "tsconfig.build.json", "--outDir", temporary], {
            cwd: repoRoot,
            encoding: "utf-8",
        });
        if (result.status !== 0) {
            r.fail(`TypeScript compilation failed:\n${result.stdout}${result.stderr}`);
            return;
        }
        const emitted = findFilesRecursive(temporary, (p) => p.endsWith(".mjs")).sort();
        for (const filePath of emitted) {
            const rel = relPosix(temporary, filePath);
            const runtime = join(repoRoot, rel);
            if (!existsSync(runtime) || !statSync(runtime).isFile()) {
                r.fail(`${rel}: missing TypeScript output - run \`make build\``);
            }
            else {
                const emittedBuf = readFileSync(filePath);
                const runtimeBuf = readFileSync(runtime);
                if (!emittedBuf.equals(runtimeBuf)) {
                    r.fail(`${rel}: stale TypeScript output - run \`make build\``);
                }
                else {
                    r.ok(rel);
                }
            }
        }
        if (emitted.length === 0) {
            r.fail("TypeScript compilation emitted no runtime files");
        }
    }
    finally {
        rmSync(temporary, { recursive: true, force: true });
    }
}
export function run(repoRoot = REPO_ROOT) {
    const r = new Reporter();
    checkTypescriptSync(r, repoRoot);
    checkNativeValidator(r, repoRoot);
    checkRepoSpecificManifests(r, repoRoot);
    checkMarketplace(r, repoRoot);
    checkRepoVersionSync(r, repoRoot);
    checkBuildSync(r, repoRoot);
    checkVscode(r, repoRoot);
    checkPiPackage(r, repoRoot);
    checkParity(r, repoRoot);
    checkSkillsSelfContained(r, repoRoot);
    checkReadme(r, repoRoot);
    console.log();
    if (r.errors.length > 0) {
        console.error(`ERROR ${String(r.errors.length)} error(s):`);
        for (const e of r.errors) {
            console.error(`  - ${e}`);
        }
        return false;
    }
    console.log("OK All checks passed.");
    return true;
}
export function main() {
    const ok = run();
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
