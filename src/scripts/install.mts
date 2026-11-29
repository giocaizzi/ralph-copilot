#!/usr/bin/env node
// Install what a harness cannot take from the marketplace, from this checkout, on every OS (plain copies, no
// symlinks). Re-run after `git pull`; files a previous run installed and this one no longer ships are removed.
//   node scripts/install.mjs codex        agents (.generated/codex/*.toml) -> $CODEX_HOME/agents (default ~/.codex)
//   node scripts/install.mjs opencode     skills and agents (.generated/opencode/*.md) -> $XDG_CONFIG_HOME/opencode (default ~/.config/opencode)
//   node scripts/install.mjs antigravity  skills and agents (.generated/antigravity/*.md) -> $GEMINI_CONFIG_DIR (default ~/.gemini/config)
// Claude Code, Copilot CLI and VS Code install from the marketplace, Codex its plugins too, pi with
// `pi install git:github.com/giocaizzi/ralph-copilot`.

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS = join(REPO, "plugins");

export const RECORD_FILE = ".ralph-copilot.json";
export const INSTALL_HARNESSES = ["codex", "opencode", "antigravity"] as const;
export type InstallHarness = (typeof INSTALL_HARNESSES)[number];
export type PlanItem = [src: string, rel: string];

export interface InstallOptions {
  dryRun?: boolean;
  pluginsRoot?: string;
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.every((item): item is string => typeof item === "string");

const plugins = (pluginsRoot: string): string[] =>
  existsSync(pluginsRoot)
    ? readdirSync(pluginsRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("."))
        .map((d) => join(pluginsRoot, d.name))
        .sort()
    : [];

const ls = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      )
    : [];

// [source, target-relative path] pairs for a harness.
export function plan(
  harness: string,
  pluginsRoot: string = PLUGINS,
): PlanItem[] {
  if (harness === "codex") {
    return plugins(pluginsRoot).flatMap((p) =>
      ls(join(p, ".generated", "codex"))
        .filter((f) => f.isFile() && f.name.endsWith(".toml"))
        .map((f): PlanItem => [
          join(p, ".generated", "codex", f.name),
          join("agents", f.name),
        ]),
    );
  }
  if (harness === "opencode") {
    return [
      ...plugins(pluginsRoot).flatMap((p) =>
        ls(join(p, "skills"))
          .filter((d) => d.isDirectory())
          .map((d): PlanItem => [
            join(p, "skills", d.name),
            join("skills", d.name),
          ]),
      ),
      ...plugins(pluginsRoot).flatMap((p) =>
        ls(join(p, ".generated", "opencode"))
          .filter((f) => f.isFile() && f.name.endsWith(".md"))
          .map((f): PlanItem => [
            join(p, ".generated", "opencode", f.name),
            join("agents", f.name),
          ]),
      ),
    ];
  }
  if (harness === "antigravity") {
    return [
      ...plugins(pluginsRoot).flatMap((p) =>
        ls(join(p, "skills"))
          .filter((d) => d.isDirectory())
          .map((d): PlanItem => [
            join(p, "skills", d.name),
            join("skills", d.name),
          ]),
      ),
      ...plugins(pluginsRoot).flatMap((p) =>
        ls(join(p, ".generated", "antigravity"))
          .filter((f) => f.isFile() && f.name.endsWith(".md"))
          .flatMap((f): PlanItem[] => {
            const name = f.name.slice(0, -3);
            return [
              [
                join(p, ".generated", "antigravity", f.name),
                join("agents", name, "agent.md"),
              ],
              [
                join(p, ".generated", "antigravity", f.name),
                join("agents", f.name),
              ],
            ];
          }),
      ),
    ];
  }
  throw new Error(`unknown harness ${harness}: codex, opencode or antigravity`);
}

const isInside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

export function targetDir(
  harness: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (harness === "codex") {
    return env.CODEX_HOME ?? join(homedir(), ".codex");
  }
  if (harness === "antigravity") {
    return env.GEMINI_CONFIG_DIR ?? join(homedir(), ".gemini", "config");
  }
  if (harness === "opencode") {
    return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode");
  }
  throw new Error(`unknown harness ${harness}: codex, opencode or antigravity`);
}

function readRecord(recordPath: string): string[] {
  if (!existsSync(recordPath)) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(recordPath, "utf8"));
    return isStringArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function install(
  harness: string,
  dir: string = targetDir(harness),
  options: InstallOptions = {},
): string[] {
  const pluginsRoot = options.pluginsRoot ?? PLUGINS;
  const dryRun = options.dryRun ?? false;
  const record = join(dir, RECORD_FILE);
  const items = plan(harness, pluginsRoot);
  const now = items.map(([, rel]) => rel);

  if (dryRun) {
    return now.map((rel) => relative(process.cwd(), join(dir, rel)));
  }

  const before = readRecord(record);
  for (const rel of before) {
    const target = join(dir, rel);
    if (!now.includes(rel) && isInside(dir, target)) {
      rmSync(target, { recursive: true, force: true });
      // Remove the parent directories the prune left empty, up to (not including) dir.
      for (
        let parent = dirname(target);
        isInside(dir, parent);
        parent = dirname(parent)
      ) {
        try {
          rmdirSync(parent);
        } catch {
          break; // not empty, or not there: stop
        }
      }
    }
  }

  mkdirSync(dir, { recursive: true });
  for (const [src, rel] of items) {
    const dest = join(dir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    rmSync(dest, { recursive: true, force: true });
    cpSync(src, dest, { recursive: true });
  }
  writeFileSync(record, JSON.stringify(now, null, 2) + "\n");
  return now.map((rel) => relative(process.cwd(), join(dir, rel)));
}

function checkInstalled(
  harness: string,
  dir: string,
  pluginsRoot: string,
): boolean {
  const items = plan(harness, pluginsRoot);
  const expected = items.map(([, rel]) => rel);
  const record = readRecord(join(dir, RECORD_FILE));
  let ok = true;

  if (
    record.length !== expected.length ||
    record.some((entry, idx) => entry !== expected[idx])
  ) {
    console.error(`${harness}: ${RECORD_FILE} in ${dir} is out of date`);
    ok = false;
  }
  for (const [, rel] of items) {
    if (!existsSync(join(dir, rel))) {
      console.error(`${harness}: missing ${join(dir, rel)}`);
      ok = false;
    }
  }
  return ok;
}

export function run(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
  pluginsRoot: string = PLUGINS,
): boolean {
  let dryRun = false;
  let check = false;
  const harnesses: string[] = [];

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--check") {
      check = true;
    } else {
      harnesses.push(arg);
    }
  }

  if (harnesses.length === 0) {
    console.error(
      "usage: node scripts/install.mjs [--dry-run|--check] codex|opencode|antigravity [...]",
    );
    return false;
  }

  let ok = true;
  for (const h of harnesses) {
    const dir = targetDir(h, env);
    if (check) {
      if (checkInstalled(h, dir, pluginsRoot)) {
        console.log(`${h}: up to date in ${dir}`);
      } else {
        ok = false;
      }
      continue;
    }
    const installed = install(h, dir, { dryRun, pluginsRoot });
    const prefix = dryRun ? "[dry-run] " : "";
    console.log(`${prefix}${h}: ${String(installed.length)} item(s) in ${dir}`);
  }
  return ok;
}

export function main(argv: string[] = process.argv.slice(2)): void {
  const ok = run(argv);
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
