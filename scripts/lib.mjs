// Shared helpers. Node built-ins only; works on macOS, Linux, WSL and Windows.
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

export const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined);

// Config dir: $LUDICROUS_SPEED_CONFIG, else XDG on unix, %APPDATA% on Windows.
export function configDir() {
  if (process.env.LUDICROUS_SPEED_CONFIG) return process.env.LUDICROUS_SPEED_CONFIG;
  if (process.platform === "win32" && process.env.APPDATA) return join(process.env.APPDATA, "ludicrous-speed");
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "ludicrous-speed");
}

// Skills dirs searched for `requires`; override with $LUDICROUS_SPEED_SKILL_DIRS (path-delimiter separated).
export function skillDirs() {
  const env = process.env.LUDICROUS_SPEED_SKILL_DIRS;
  if (env) return env.split(process.platform === "win32" ? ";" : ":").filter(Boolean);
  return [join(homedir(), ".claude", "skills"), join(homedir(), ".codex", "skills"), join(homedir(), ".agents", "skills")];
}

export function git(cwd, ...a) {
  const r = spawnSync("git", a, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${(r.stderr || "").trim()}`);
  return r.stdout.trim();
}

export const die = (msg, code = 1) => { console.error(msg); process.exit(code); };

// True when the calling module is the entry script (Windows-safe file URL comparison). realpath because Node
// resolves symlinks in import.meta.url (symlinked skill installs, macOS /var -> /private/var).
export const isMain = (metaUrl) => !!process.argv[1] && existsSync(process.argv[1]) && metaUrl === pathToFileURL(realpathSync(process.argv[1])).href;

export function findSkill(name, dirs = skillDirs()) {
  for (const d of dirs) if (existsSync(join(d, name, "SKILL.md"))) return join(d, name);
  return null;
}

// What to do after a relay run, from the result.json contract shared by the delegate relays.
const USAGE_LIMIT = /usage limit|rate limit|quota|insufficient credit|429/i;
export function nextAction(result, fallbackOn = ["failed-no-files", "usage-limit"]) {
  if (!result) return { action: "wait" };
  const touched = Array.isArray(result.touchedFiles) ? result.touchedFiles.length : null;
  const text = `${result.finalMessage || ""}\n${result.stderrTail || ""}\n${result.errorText || ""}`;
  if (result.status === "completed") return { action: "review", why: "run completed; read the diff and re-run the gates" };
  if (result.status === "aborted")
    return { action: "redispatch", why: `relay was killed from outside (${result.signal || "signal"}); same lane, detached` };
  if (result.status === "timeout") return { action: "stop", why: "relay watchdog fired; inspect the tree before anything else" };
  if (result.status?.endsWith("_unavailable")) return { action: "next-lane", why: "implementer CLI not installed" };
  if (result.status === "failed") {
    if (touched) return { action: "review", why: `failed but edited ${touched} file(s); review, never replay` };
    if (fallbackOn.includes("usage-limit") && USAGE_LIMIT.test(text)) return { action: "next-lane", why: "usage limit" };
    if (fallbackOn.includes("failed-no-files") && touched === 0) return { action: "next-lane", why: "failed with no edits" };
  }
  return { action: "stop", why: `unhandled status ${result.status}` };
}
