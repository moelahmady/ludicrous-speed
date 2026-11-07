#!/usr/bin/env node
// Merge user + repo config, validate it, print the resolved config as JSON.
// Exit 0 = valid, 1 = invalid (every problem is printed), 2 = usage error.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { args, readJson, configDir, skillDirs, die, isMain } from "./lib.mjs";

export const DEFAULTS = {
  tracker: { type: "none" },
  forge: { type: "github", trunk: "main", stacks: "plain" },
  gates: { lint: null, scopedTests: null, guards: [], fullSuite: null },
  execution: { maxParallel: 3, taskSizeLines: [50, 300], worktreeRoot: ".worktrees", postWorktree: [], fastLaneMaxTasks: 1 },
  delegation: {
    mode: "self",
    requires: [],
    lanes: {
      decompose: { via: "self", model: "opus" },
      implement: [{ via: "self", model: "sonnet" }, { via: "self", model: "opus" }],
      reviewMain: { via: "self", model: "opus" },
      reviewDebate: { via: "self", model: "sonnet", persona: "adversarial" },
      decide: { use: "reviewDebate" },
    },
    fallbackOn: ["failed-no-files", "usage-limit"],
  },
  brief: { oneShot: true, maxTestRuns: 2, noAttribution: true },
  review: { perLayer: "lanes", fixSeverities: ["critical", "important"], deep: null },
  finish: { default: "fold", mergeOnGreen: false },
  safety: { noAdminMerge: true, noReviewers: true, attributionSweep: true },
};

const TRACKERS = ["jira", "github", "none"];
const FORGES = ["github"];
const STACKS = ["gh-stack", "plain"];
const LANES = ["decompose", "implement", "reviewMain", "reviewDebate", "decide"];

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function merge(a, b) {
  if (!isObj(a) || !isObj(b)) return b === undefined ? a : b;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = merge(a[k], b[k]);
  return out;
}

// A repo override may only tighten brief/safety: booleans stay true, maxTestRuns may only go down.
function loosened(user, repo) {
  const errs = [];
  for (const block of ["brief", "safety"]) {
    for (const [k, v] of Object.entries(repo?.[block] || {})) {
      const base = user[block][k];
      if (typeof base === "boolean" && base && v === false) errs.push(`repo override loosens ${block}.${k}`);
      if (typeof base === "number" && v > base) errs.push(`repo override raises ${block}.${k} ${base} -> ${v}`);
    }
  }
  return errs;
}

const identity = (lane) => `${lane.via || "self"}|${lane.lane || ""}|${lane.model || ""}`;

export function validate(cfg, repoOverride, userCfg, dirs = skillDirs()) {
  const errs = [];
  if (!TRACKERS.includes(cfg.tracker?.type)) errs.push(`tracker.type must be one of ${TRACKERS} (linear: not implemented)`);
  if (cfg.tracker?.type === "jira" && !cfg.tracker.project) errs.push("tracker.project is required for jira");
  if (!FORGES.includes(cfg.forge?.type)) errs.push(`forge.type must be one of ${FORGES} (gitlab: not implemented)`);
  if (!STACKS.includes(cfg.forge?.stacks)) errs.push(`forge.stacks must be one of ${STACKS}`);
  if (!cfg.forge?.trunk) errs.push("forge.trunk is required");
  const ex = cfg.execution || {};
  if (!Number.isInteger(ex.maxParallel) || ex.maxParallel < 1) errs.push("execution.maxParallel must be an integer >= 1");
  if (!Array.isArray(ex.postWorktree)) errs.push("execution.postWorktree must be an array of commands");
  if (!Number.isInteger(ex.fastLaneMaxTasks) || ex.fastLaneMaxTasks < 0) errs.push("execution.fastLaneMaxTasks must be an integer >= 0 (0 disables the fast lane)");

  const d = cfg.delegation;
  if (!["self", "skills"].includes(d.mode)) errs.push('delegation.mode must be "self" or "skills"');
  for (const name of Object.keys(d.lanes)) if (!LANES.includes(name)) errs.push(`unknown lane ${name}`);
  const resolveLane = (name) => {
    const l = d.lanes[name];
    return l?.use ? d.lanes[l.use] : l;
  };
  for (const name of LANES) {
    const l = resolveLane(name);
    if (!l) { errs.push(`lane ${name} is missing`); continue; }
    for (const hop of [].concat(l)) {
      if (!hop.via) errs.push(`lane ${name}: every entry needs "via" ("self" or a delegate skill)`);
      if (hop.via === "self" && !hop.model) errs.push(`lane ${name}: a self entry needs "model"`);
      if (hop.via && hop.via !== "self" && !d.requires.includes(hop.via))
        errs.push(`lane ${name} uses ${hop.via} but it is not in delegation.requires`);
      if (hop.via && hop.via !== "self" && d.mode === "self")
        errs.push(`lane ${name} uses ${hop.via} while delegation.mode is "self"`);
    }
  }
  const main = resolveLane("reviewMain"), deb = resolveLane("reviewDebate");
  if (main && deb && identity(main) === identity(deb))
    errs.push("reviewDebate resolves to the same provider and model as reviewMain; the debate needs a different model or provider");
  if (cfg.review.perLayer === "debate-review" && !d.requires.includes("debate-review"))
    errs.push('review.perLayer is "debate-review" but debate-review is not in delegation.requires');

  if (!["fold", "consolidate", "merge-stack"].includes(cfg.finish?.default)) errs.push('finish.default must be "fold", "consolidate" or "merge-stack"');
  if (typeof cfg.finish?.mergeOnGreen !== "boolean") errs.push("finish.mergeOnGreen must be true or false");
  const deep = cfg.review.deep;
  if (deep !== null && (typeof deep !== "object" || typeof deep.command !== "string" || !deep.command.trim()))
    errs.push('review.deep must be null or { "command": "<command or skill>", "args": "<optional>" }');

  for (const skill of d.requires) {
    if (!dirs.some((dir) => existsSync(join(dir, skill, "SKILL.md")))) {
      const lanes = LANES.filter((n) => [].concat(resolveLane(n) || []).some((h) => h.via === skill));
      errs.push(`required skill ${skill} is not installed${lanes.length ? ` (needed by lane ${lanes.join(", ")})` : ""}; install it or switch the lane to "self"`);
    }
  }
  if (repoOverride && userCfg) errs.push(...loosened(userCfg, repoOverride));
  return errs;
}

// Lanes replace per lane name, never per field: a default model must not leak into a configured lane.
export function mergeConfig(base, over) {
  const out = merge(base, over || {});
  out.delegation.lanes = { ...base.delegation.lanes, ...(over?.delegation?.lanes || {}) };
  return out;
}
export const withDefaults = (c) => mergeConfig(DEFAULTS, c);

export function loadFile(path) {
  const c = readJson(path);
  if (!c) die(`no such config ${path}`, 2);
  const cfg = withDefaults(c);
  return { cfg, user: cfg, repoCfg: undefined, sources: { user: path, repo: null } };
}

export function load(repo) {
  const userPath = join(configDir(), "config.json");
  const user = readJson(userPath);
  const repoCfg = repo ? readJson(join(repo, ".ludicrous-speed.json")) : undefined;
  // A user config with a delegation block replaces the default lanes instead of merging into them.
  const base = withDefaults(user);
  const cfg = mergeConfig(base, repoCfg);
  return { cfg, user: base, repoCfg, sources: { user: user ? userPath : null, repo: repoCfg ? join(repo, ".ludicrous-speed.json") : null } };
}

if (isMain(import.meta.url)) {
  const a = args();
  if (a.help) die("usage: validate-config.mjs [--repo <dir>] [--config <file>]", 0);
  let loaded;
  if (a.config) loaded = loadFile(resolve(a.config));
  else loaded = load(a.repo ? resolve(a.repo) : undefined);
  const errs = validate(loaded.cfg, loaded.repoCfg, loaded.user);
  if (errs.length) { console.error(errs.map((e) => `✗ ${e}`).join("\n")); process.exit(1); }
  console.log(JSON.stringify({ sources: loaded.sources, config: loaded.cfg }, null, 2));
}
