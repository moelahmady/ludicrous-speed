// Install the skill and write its config, by guided questions or as a starter file to edit by hand.
//   node scripts/install.mjs [--skills-dir <dir>|none] [--mode guided|manual|skip] [--scope user|repo] [--repo <dir>] [--force] [--no-companions]
// Every flag you pass skips its question. Enter accepts the [default] shown. Missing delegate/debate skills the
// config names are offered for install with `npx skills` (--no-companions skips that).
import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { args, configDir, die, findSkill, isMain, readJson, skillDirs } from "./lib.mjs";
import { DEFAULTS, validate, withDefaults, mergeConfig } from "./validate-config.mjs";

const skillRoot = dirname(dirname(fileURLToPath(import.meta.url)));

// One interface, one line queue: readline/promises question() drops lines when stdin is piped all at once.
// Opened only when run as a script, so importing this module (the self-test does) never holds stdin open.
let rl;
const lines = [];
const waiters = [];
let closed = false;
function openInput() {
  rl = createInterface({ input: process.stdin });
  rl.on("line", (l) => { const w = waiters.shift(); if (w) w(l); else lines.push(l); });
  rl.on("close", () => { closed = true; while (waiters.length) waiters.shift()(null); });
}

function nextLine() {
  if (lines.length) return Promise.resolve(lines.shift());
  if (closed) return Promise.resolve(null);
  return new Promise((r) => waiters.push(r));
}

async function ask(prompt, def = "") {
  process.stdout.write(`${prompt}${def === "" || def === undefined ? "" : ` [${def}]`}: `);
  const line = await nextLine();
  if (line === null) return def;
  const t = line.trim();
  return t === "" ? def : t;
}

async function choose(prompt, options, def) {
  console.log(prompt);
  options.forEach((o, i) => console.log(`  ${i + 1}) ${o.name} - ${o.description}`));
  for (;;) {
    const v = await ask("Choice", def);
    const hit = options.find((o) => o.name === v) || options[Number(v) - 1];
    if (hit) return hit.name;
    console.log(`  not an option: ${v}`);
  }
}

async function yesNo(prompt, def) {
  for (;;) {
    process.stdout.write(`${prompt} [${def ? "Y/n" : "y/N"}]: `);
    const line = await nextLine();
    if (line === null) return def;
    const t = line.trim().toLowerCase();
    if (t === "") return def;
    if (t === "y" || t === "yes") return true;
    if (t === "n" || t === "no") return false;
    console.log("  answer y or n");
  }
}

async function int(prompt, def, min) {
  for (;;) {
    const v = await ask(prompt, def);
    const n = Number(v);
    if (Number.isInteger(n) && n >= min) return n;
    console.log(`  enter an integer >= ${min}`);
  }
}

async function required(prompt) {
  for (;;) {
    const v = await ask(prompt, "");
    if (v !== "") return v;
    if (closed) die(`input closed before ${prompt} was answered`, 2);
    console.log(`  ${prompt} is required`);
  }
}

// Companion skills and the package that ships each one.
const REVIEW_SKILLS = "amElnagdy/review-skills", DELEGATE_SKILLS = "amElnagdy/delegate-skills";
export const sourceOf = (s) =>
  ["debate-review", "babysit-pr"].includes(s) ? REVIEW_SKILLS : s.endsWith("-delegate") || s === "delegate-setup" ? DELEGATE_SKILLS : null;
const AGENTS = { "~/.claude/skills": "claude-code", "~/.codex/skills": "codex" };

async function installCompanions(requires, agent) {
  const missing = requires.filter((s) => !findSkill(s));
  if (!missing.length) return;
  const groups = {};
  for (const s of missing) (groups[sourceOf(s) || ""] ||= []).push(s);
  console.log("These skills are named in the config but not installed:");
  for (const [src, names] of Object.entries(groups)) console.log(`  ${names.join(", ")} - ${src || "unknown source, install it yourself"}`);
  delete groups[""];
  if (!Object.keys(groups).length || !(await yesNo("Install them now with npx skills?", true))) return;
  for (const [src, names] of Object.entries(groups)) {
    const cmd = ["-y", "skills@latest", "add", src, "-g", "-y", "-s", ...names, ...(agent ? ["-a", agent] : [])];
    console.log(`$ npx ${cmd.join(" ")}`);
    const r = spawnSync("npx", cmd, { stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) console.log(`  ✗ install from ${src} failed; run: npx skills add ${src} -g -s ${names.join(" ")}`);
  }
}

const expand = (p) => (p === "~" ? homedir() : p.startsWith("~/") || p.startsWith("~\\") ? join(homedir(), p.slice(2)) : p);

function delegateSkills() {
  const found = [];
  for (const dir of skillDirs()) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir))
      if (name.endsWith("-delegate") && existsSync(join(dir, name, "SKILL.md"))) found.push(name);
  }
  return [...new Set(found)];
}

async function main() {
  const a = args();
  if (a.help) die("usage: install.mjs [--skills-dir <dir>|none] [--mode guided|manual|skip] [--scope user|repo] [--repo <dir>] [--force]", 0);
  if (a["skills-dir"] === true) die("--skills-dir needs a value (or none)", 2);
  if (a.repo === true) die("--repo needs a dir", 2);

  // Step 1: install the skill.
  let installDir = a["skills-dir"];
  if (installDir === undefined) {
    installDir = await choose("Install the skill into", [
      { name: "~/.claude/skills", description: "Claude Code" },
      { name: "~/.codex/skills", description: "Codex" },
      { name: "~/.agents/skills", description: "other agents" },
      { name: "custom", description: "type a path" },
      { name: "none", description: "skip installing the skill" },
    ], "~/.claude/skills");
    if (installDir === "custom") installDir = await required("Skills directory");
  }
  let cmdRoot = skillRoot;
  if (installDir !== "none") {
    const dir = resolve(expand(installDir));
    const dest = resolve(dir, "ludicrous-speed");
    if (dest === resolve(skillRoot)) {
      console.log("already running from the installed copy");
    } else {
      let proceed = true;
      if (existsSync(dest)) {
        if (!a.force) proceed = await yesNo(`${dest} exists. Replace it?`, false);
        if (proceed) rmSync(dest, { recursive: true, force: true });
      }
      if (proceed) {
        const skip = new Set([".git", ".ludicrous-speed", ".worktrees", ".delegate-notes", "node_modules"]);
        mkdirSync(dir, { recursive: true });
        cpSync(skillRoot, dest, { recursive: true, filter: (src) => !skip.has(basename(src)) });
        console.log(`✓ installed to ${dest}`);
        cmdRoot = dest;
      }
    }
  }

  // Step 2: config mode.
  let mode = a.mode;
  if (mode === undefined)
    mode = await choose("Configure ludicrous-speed", [
      { name: "guided", description: "answer questions, the config is written for you" },
      { name: "manual", description: "write a starter config with every default, then edit it yourself" },
      { name: "skip", description: "no config (everything runs in self mode with defaults)" },
    ], "guided");
  if (mode === "skip") {
    console.log("no config written; every run uses self mode with defaults");
    return;
  }
  if (!["guided", "manual"].includes(mode)) die(`unknown --mode ${mode} (guided, manual, skip)`, 2);

  // Step 3: scope and target path.
  let scope = a.scope;
  if (scope === undefined)
    scope = await choose("Where should the config live?", [
      { name: "user", description: `${join(configDir(), "config.json")}, used for every repo` },
      { name: "repo", description: ".ludicrous-speed.json, this repo only" },
    ], "user");
  if (!["user", "repo"].includes(scope)) die(`unknown --scope ${scope} (user, repo)`, 2);

  let repoDir;
  if (scope === "repo") {
    repoDir = resolve(a.repo || (await ask("Repo root", process.cwd())));
    if (!existsSync(join(repoDir, ".git"))) die(`${repoDir} is not a git repo root`, 2);
  }
  const target = scope === "user" ? join(configDir(), "config.json") : join(repoDir, ".ludicrous-speed.json");
  if (existsSync(target) && !a.force) {
    const overwrite = await yesNo(`${target} exists. Overwrite it (a .bak copy is kept)?`, false);
    if (!overwrite) { console.log("kept existing config"); return; }
  }
  if (existsSync(target)) copyFileSync(target, target + ".bak");

  // Step 4: build the config.
  // A repo starter begins from the effective user config, so writing it changes nothing until edited.
  const cfg = structuredClone(scope === "repo" ? withDefaults(readJson(join(configDir(), "config.json"))) : DEFAULTS);
  if (mode === "manual") {
    if (scope === "repo") { delete cfg.brief; delete cfg.safety; }
  } else {
    // Tracker.
    const tracker = await choose("Tracker", [
      { name: "jira", description: "Jira" },
      { name: "github", description: "GitHub issues" },
      { name: "none", description: "no tracker" },
    ], "none");
    cfg.tracker = { type: tracker };
    if (tracker === "jira") {
      cfg.tracker = { type: "jira", project: await required("Jira project key") };
      const st = await ask("Initial status (blank = project default)", "");
      if (st) cfg.tracker.initialStatus = st;
      const ek = await ask("Existing epic key (blank = create one per run)", "");
      if (ek) cfg.tracker.epicKey = ek;
    }

    // Forge.
    cfg.forge.trunk = await ask("Trunk branch PRs target", "main");
    cfg.forge.stacks = await choose("Stacked branches", [
      { name: "plain", description: "rebased branches, plain gh" },
      { name: "gh-stack", description: "needs the gh stack extension" },
    ], "plain");
    cfg.forge.host = await ask("GitHub Enterprise host (blank = github.com)", "");
    if (!cfg.forge.host) delete cfg.forge.host;
    cfg.forge.type = "github";

    // Gates.
    cfg.gates.lint = (await ask("Lint command, {files} = touched files (blank = none)", "")) || null;
    cfg.gates.scopedTests = (await ask("Scoped test command, {tests} = test targets (blank = none)", "")) || null;
    cfg.gates.guards = [];
    for (;;) {
      const g = await ask("Extra guard command (blank to finish)", "");
      if (!g) break;
      cfg.gates.guards.push(g);
    }
    cfg.gates.fullSuite = (await ask("Full suite command, run once at the end (blank = none)", "")) || null;

    // Execution (taskSizeLines, worktreeRoot and postWorktree keep their defaults).
    cfg.execution.maxParallel = await int("Max parallel implementer runs", 3, 1);
    cfg.execution.fastLaneMaxTasks = await int("Fast lane: max tasks per repo (0 disables)", 1, 0);

    // Delegation.
    const fallbackOn = ["failed-no-files", "usage-limit"];
    const dmode = await choose("Delegation", [
      { name: "self", description: "the orchestrator's own subagents do everything" },
      { name: "skills", description: "route lanes to delegate skills" },
    ], "self");
    if (dmode === "self") {
      const decompose = await ask("Decompose model", "opus");
      const primary = await ask("Implement model", "sonnet");
      const fallback = await ask("Implement fallback model (none = no fallback)", "opus");
      cfg.delegation = {
        mode: "self",
        requires: [],
        lanes: {
          decompose: { via: "self", model: decompose },
          implement: [{ via: "self", model: primary }, ...(fallback !== "none" ? [{ via: "self", model: fallback }] : [])],
          reviewMain: { via: "self", model: "opus" },
          reviewDebate: { via: "self", model: "sonnet", persona: "adversarial" },
          decide: { use: "reviewDebate" },
        },
        fallbackOn,
      };
    } else {
      const found = delegateSkills();
      console.log(found.length ? `Detected delegate skills: ${found.join(", ")}` : "Detected delegate skills: none found");
      console.log(`Any <cli>-delegate from ${DELEGATE_SKILLS} works; missing ones are offered for install at the end.`);
      const requires = [];
      const laneEntry = async (name, defModel) => {
        const via = await ask(`${name}: via (self or a delegate skill)`, "self");
        if (via === "self") return { via: "self", model: await ask(`${name}: model`, defModel) };
        if (!requires.includes(via)) requires.push(via);
        return { via, lane: await required(`${name}: lane in ${via}`) };
      };
      const lanes = {};
      lanes.decompose = await laneEntry("decompose", "opus");
      lanes.implement = [await laneEntry("implement hop 1", "sonnet")];
      while (await yesNo("Add another implement fallback hop?", false))
        lanes.implement.push(await laneEntry(`implement hop ${lanes.implement.length + 1}`, "sonnet"));
      lanes.reviewMain = await laneEntry("reviewMain", "opus");
      const deb = await laneEntry("reviewDebate", "sonnet");
      lanes.reviewDebate = deb.via === "self" ? { ...deb, persona: "adversarial" } : deb;
      lanes.decide = { use: "reviewDebate" };
      cfg.delegation = { mode: "skills", requires, lanes, fallbackOn };
    }

    // Review.
    cfg.review.perLayer = await choose("Per-layer review", [
      { name: "lanes", description: "reviewMain then reviewDebate" },
      { name: "debate-review", description: `run the debate-review skill (${REVIEW_SKILLS})` },
    ], "lanes");
    if (cfg.review.perLayer === "debate-review" && !cfg.delegation.requires.includes("debate-review"))
      cfg.delegation.requires.push("debate-review");
    const deep = await ask("Deep-review command run on every layer PR (blank = none)", "");
    if (deep) {
      cfg.review.deep = { command: deep };
      const da = await ask(`Args for ${deep}`, "");
      if (da) cfg.review.deep.args = da;
    } else cfg.review.deep = null;
    cfg.review.fixSeverities = ["critical", "important"];

    // Finish.
    cfg.finish.default = await choose("Finish strategy", [
      { name: "fold", description: "layers merged top-to-bottom into the bottom PR" },
      { name: "consolidate", description: "new combined branch" },
      { name: "merge-stack", description: "user merges the stack" },
    ], "fold");
    cfg.finish.mergeOnGreen = await yesNo("Merge the final PR into the trunk once CI is green?", false);

    if (scope === "repo") { delete cfg.brief; delete cfg.safety; }
  }

  // Step 5: install missing companion skills, validate, write, report.
  if (!a["no-companions"]) await installCompanions(cfg.delegation?.requires || [], AGENTS[a["skills-dir"] ?? installDir]);
  let errs;
  if (scope === "user") {
    errs = validate(withDefaults(cfg));
  } else {
    const user = withDefaults(readJson(join(configDir(), "config.json")));
    errs = validate(mergeConfig(user, cfg), cfg, user);
  }
  if (errs.length) {
    for (const e of errs) console.log(`✗ ${e}`);
    if (!(await yesNo("Write it anyway and fix it by hand?", false))) die("config not written", 1);
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`✓ wrote ${target}`);
  if (mode === "manual") console.log("Edit it, see references/config.md (every key) and examples/");
  console.log(`Check it with: node ${join(cmdRoot, "scripts", "validate-config.mjs")}${scope === "repo" ? ` --repo ${repoDir}` : ""}`);
}

if (isMain(import.meta.url)) openInput(), main().then(
  () => rl.close(),
  (e) => { rl.close(); die(e?.stack || String(e), 1); }
);
