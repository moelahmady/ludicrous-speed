#!/usr/bin/env node
// Run state in <repo>/.ludicrous-speed/<run>/run.json (default run "default"): tasks, waves, branches, PRs,
// reviews, decisions. Pass the same --run <id> on every call so parallel runs in one repo never collide.
//   init   --repo <dir> --spec <path|url>          create state; add state dir + worktree root to .git/info/exclude
//   add    --repo <dir> --id T1 --title "..." [--depends T0,T2] [--files a,b] [--test "cmd"]
//   set    --repo <dir> --id T1 --phase dispatched [--branch b] [--pr url] [--ticket KEY] [--hop 1] [--note "..."]
//   decide --repo <dir> --id T1 --question "..." --pick "..." --objection "..." [--contract-change]
//   waves  --repo <dir>                              print the waves (topological layers) as JSON
//   show   --repo <dir>
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { args, die, git, isMain } from "./lib.mjs";

export const PHASES = ["planned", "ticketed", "dispatched", "implemented", "verified", "pr-open", "reviewed", "blocked"];

export function waves(tasks) {
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) for (const d of t.dependsOn) if (!ids.has(d)) throw new Error(`${t.id} depends on unknown ${d}`);
  const done = new Set(), out = [];
  while (done.size < tasks.length) {
    const wave = tasks.filter((t) => !done.has(t.id) && t.dependsOn.every((d) => done.has(d))).map((t) => t.id);
    if (!wave.length) throw new Error("dependency cycle among " + tasks.filter((t) => !done.has(t.id)).map((t) => t.id));
    wave.forEach((id) => done.add(id));
    out.push(wave);
  }
  return out;
}

// Tasks in the same wave that share a file cannot run in parallel; report them so the plan serialises them.
export function fileConflicts(tasks, wave) {
  const seen = new Map(), clashes = [];
  for (const id of wave) for (const f of tasks.find((t) => t.id === id).files) {
    if (seen.has(f)) clashes.push([seen.get(f), id, f]); else seen.set(f, id);
  }
  return clashes;
}

let RUN = "default";
const path = (repo) => join(repo, ".ludicrous-speed", RUN, "run.json");
const read = (repo) => { if (!existsSync(path(repo))) die("no run state; run init first", 2); return JSON.parse(readFileSync(path(repo), "utf8")); };
const write = (repo, s) => { s.updatedAt = new Date().toISOString(); writeFileSync(path(repo), JSON.stringify(s, null, 2)); };
const list = (v) => (v ? String(v).split(",").map((x) => x.trim()).filter(Boolean) : []);

if (isMain(import.meta.url)) {
  const a = args(), cmd = a._[0];
  if (!a.repo) die("missing --repo", 2);
  const repo = resolve(a.repo);
  if (a.run) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(a.run)) die("--run must be 1-64 of [A-Za-z0-9._-]", 2);
    RUN = a.run;
  }
  if (cmd === "init") {
    mkdirSync(dirname(path(repo)), { recursive: true });
    if (existsSync(path(repo)) && !a.force) die("run state exists; use show, or --force to start over", 2);
    write(repo, { spec: a.spec || null, startedAt: new Date().toISOString(), tasks: [], decisions: [] });
    let exclude = git(repo, "rev-parse", "--git-path", "info/exclude");
    if (!isAbsolute(exclude)) exclude = join(repo, exclude);
    mkdirSync(dirname(exclude), { recursive: true });
    const have = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    for (const line of ["/.ludicrous-speed/", `/${(a["worktree-root"] || ".worktrees").replace(/^\/+|\/+$/g, "")}/`])
      if (!have.split(/\r?\n/).includes(line)) appendFileSync(exclude, (have && !have.endsWith("\n") ? "\n" : "") + line + "\n");
    console.log(path(repo));
  } else if (cmd === "add") {
    const s = read(repo);
    if (!a.id || !a.title) die("add needs --id and --title", 2);
    if (s.tasks.some((t) => t.id === a.id)) die(`task ${a.id} exists`, 2);
    s.tasks.push({ id: a.id, title: a.title, dependsOn: list(a.depends), files: list(a.files), test: a.test || null, phase: "planned", hop: 0, notes: [] });
    write(repo, s);
  } else if (cmd === "set") {
    const s = read(repo), t = s.tasks.find((x) => x.id === a.id);
    if (!t) die(`no task ${a.id}`, 2);
    if (a.phase && !PHASES.includes(a.phase)) die(`phase must be one of ${PHASES}`, 2);
    for (const k of ["phase", "branch", "pr", "ticket"]) if (a[k]) t[k] = a[k];
    if (a.hop !== undefined) t.hop = Number(a.hop);
    if (a.note) t.notes.push({ at: new Date().toISOString(), note: a.note });
    write(repo, s);
  } else if (cmd === "decide") {
    const s = read(repo);
    if (!a.question || !a.pick) die("decide needs --question and --pick", 2);
    s.decisions.push({ task: a.id || null, question: a.question, pick: a.pick, objection: a.objection || null, contractChange: !!a["contract-change"], at: new Date().toISOString() });
    write(repo, s);
  } else if (cmd === "waves") {
    const s = read(repo), w = waves(s.tasks);
    console.log(JSON.stringify({ waves: w, conflicts: w.map((x) => fileConflicts(s.tasks, x)) }, null, 2));
  } else if (cmd === "show") {
    console.log(JSON.stringify(read(repo), null, 2));
  } else die("command: init | add | set | decide | waves | show", 2);
}
