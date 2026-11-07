#!/usr/bin/env node
// Offline self-test: no delegate runs, no network. `node tests/selftest.mjs`
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { nextAction } from "../scripts/lib.mjs";
import { waves, fileConflicts } from "../scripts/state.mjs";
import { DEFAULTS } from "../scripts/validate-config.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = (n) => join(here, "..", "scripts", n);
const run = (n, a, opts = {}) => spawnSync(process.execPath, [script(n), ...a], { encoding: "utf8", ...opts });
const tmp = () => mkdtempSync(join(tmpdir(), "ls-test-"));
const fakeSkills = tmp();
for (const s of ["opencode-delegate", "claude-delegate", "codex-delegate"]) {
  mkdirSync(join(fakeSkills, s, "scripts"), { recursive: true });
  writeFileSync(join(fakeSkills, s, "SKILL.md"), "---\nname: x\n---\n");
  writeFileSync(join(fakeSkills, s, "scripts", "relay.mjs"), "");
}
const env = { ...process.env, LUDICROUS_SPEED_SKILL_DIRS: fakeSkills, LUDICROUS_SPEED_CONFIG: tmp() };
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);

// config
for (const ex of ["multi-provider", "single-provider"]) {
  const r = run("validate-config.mjs", ["--config", join(here, "..", "examples", `${ex}.json`)], { env });
  assert.equal(r.status, 0, r.stderr); ok(`${ex} example validates`);
}
const cfgDir = tmp();
const write = (o) => { const p = join(cfgDir, `c${n}.json`); writeFileSync(p, JSON.stringify(o)); return p; };
let r = run("validate-config.mjs", ["--config", write({ delegation: { mode: "self", lanes: {
  decompose: { via: "self", model: "opus" }, implement: [{ via: "self", model: "opus" }],
  reviewMain: { via: "self", model: "opus" }, reviewDebate: { via: "self", model: "opus" }, decide: { use: "reviewDebate" } } } })], { env });
assert.equal(r.status, 1); assert.match(r.stderr, /same provider and model/); ok("same-model debater refused");
r = run("validate-config.mjs", ["--config", write({ delegation: { mode: "skills", requires: ["missing-delegate"], lanes: {
  decompose: { via: "self", model: "opus" }, implement: [{ via: "missing-delegate", lane: "x" }],
  reviewMain: { via: "self", model: "opus" }, reviewDebate: { via: "self", model: "sonnet" }, decide: { use: "reviewDebate" } } } })], { env });
assert.equal(r.status, 1); assert.match(r.stderr, /missing-delegate is not installed \(needed by lane implement\)/); ok("missing skill names its lane");
r = run("validate-config.mjs", [], { env, cwd: tmp() });
assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).config.delegation.mode, "self"); ok("no config = self mode defaults");

assert.equal(JSON.parse(r.stdout).config.execution.fastLaneMaxTasks, 1); ok("fast lane defaults to 1 task");

r = run("validate-config.mjs", ["--config", write({ review: { deep: { args: "x" } } })], { env });
assert.equal(r.status, 1); assert.match(r.stderr, /review.deep must be null/); ok("review.deep needs a command");

// repo override cannot loosen safety
const repo = tmp();
spawnSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
writeFileSync(join(repo, ".ludicrous-speed.json"), JSON.stringify({ safety: { noAdminMerge: false }, brief: { maxTestRuns: 5 } }));
r = run("validate-config.mjs", ["--repo", repo], { env });
assert.equal(r.status, 1); assert.match(r.stderr, /loosens safety.noAdminMerge/); assert.match(r.stderr, /raises brief.maxTestRuns/); ok("repo override loosening refused");
writeFileSync(join(repo, ".ludicrous-speed.json"), "{}");

// dispatch
const out = join(tmp(), "run"); const brief = join(tmp(), "b.md"); writeFileSync(brief, "brief");
const multi = join(here, "..", "examples", "multi-provider.json");
r = run("dispatch.mjs", ["--config", multi, "--lane", "implement", "--hop", "1", "--brief", brief, "--cd", repo, "--out-dir", out, "--dry-run"], { env });
assert.equal(r.status, 0, r.stderr); const d = JSON.parse(r.stdout);
assert.ok(d.command.includes("--lane") && d.command.includes("implement-go")); assert.equal(readFileSync(join(out, "brief.md"), "utf8"), "brief");
ok("dry-run dispatch resolves hop 1 to implement-go and copies the brief");
r = run("dispatch.mjs", ["--config", multi, "--lane", "implement", "--hop", "3", "--brief", brief, "--cd", repo, "--out-dir", out], { env });
assert.equal(r.status, 4); ok("exhausted chain exits 4");
r = run("dispatch.mjs", ["--config", multi, "--lane", "decompose", "--brief", brief, "--cd", repo, "--out-dir", out], { env });
assert.equal(r.status, 3); assert.equal(JSON.parse(r.stdout).model, "opus"); ok("self lane exits 3 with its model");
r = run("dispatch.mjs", ["--config", multi, "--lane", "decide", "--read-only", "--brief", brief, "--cd", repo, "--out-dir", out, "--dry-run"], { env });
assert.ok(JSON.parse(r.stdout).command.includes("review-debate") && JSON.parse(r.stdout).command.includes("--read-only")); assert.ok(!JSON.parse(r.stdout).command.includes("--model")); ok("decide reuses reviewDebate read-only, no leaked default model");

// watch
writeFileSync(join(out, "result.json"), JSON.stringify({ status: "failed", touchedFiles: [], finalMessage: "Go usage limit exceeded" }));
r = run("watch.mjs", ["--out-dir", out, "--interval", "1"]);
assert.equal(JSON.parse(r.stdout).next.action, "next-lane"); ok("watcher reports next-lane on usage limit");

writeFileSync(join(out, "result.json"), JSON.stringify({ status: "failed", touchedFiles: [], eventsPath: join(out, "events.jsonl") }));
writeFileSync(join(out, "events.jsonl"), JSON.stringify({ type: "error", error: { type: "provider.quota", message: "Go usage limit exceeded", status: 429 } }) + "\n");
r = run("watch.mjs", ["--out-dir", out, "--interval", "1"]);
assert.equal(JSON.parse(r.stdout).next.why, "usage limit"); ok("watcher reads quota errors from the event stream");

// next action table
assert.equal(nextAction({ status: "completed", touchedFiles: ["a"] }).action, "review");
assert.equal(nextAction({ status: "failed", touchedFiles: [" M a.py"] }).action, "review");
assert.equal(nextAction({ status: "aborted", signal: "SIGTERM" }).action, "redispatch");
assert.equal(nextAction({ status: "timeout" }).action, "stop");
assert.equal(nextAction({ status: "failed", touchedFiles: [] }, ["usage-limit"]).action, "stop");
ok("nextAction table");

// state
const T = (id, dependsOn = [], files = []) => ({ id, dependsOn, files });
assert.deepEqual(waves([T("A"), T("B", ["A"]), T("C"), T("D", ["B", "C"])]), [["A", "C"], ["B"], ["D"]]);
assert.throws(() => waves([T("A", ["B"]), T("B", ["A"])]), /cycle/);
assert.deepEqual(fileConflicts([T("A", [], ["x"]), T("C", [], ["x"])], ["A", "C"]), [["A", "C", "x"]]);
ok("waves, cycles, file conflicts");
r = run("state.mjs", ["init", "--repo", repo, "--spec", "spec.md"]); assert.equal(r.status, 0, r.stderr);
assert.match(readFileSync(join(repo, ".git", "info", "exclude"), "utf8"), /\/\.ludicrous-speed\/\n\/\.worktrees\//);
run("state.mjs", ["add", "--repo", repo, "--id", "T1", "--title", "one", "--files", "a.py"]);
run("state.mjs", ["add", "--repo", repo, "--id", "T2", "--title", "two", "--depends", "T1"]);
for (const p of ["dispatched", "verified", "reviewed"]) assert.equal(run("state.mjs", ["set", "--repo", repo, "--id", "T1", "--phase", p]).status, 0);
assert.equal(run("state.mjs", ["set", "--repo", repo, "--id", "T1", "--phase", "bogus"]).status, 2);
run("state.mjs", ["decide", "--repo", repo, "--id", "T2", "--question", "q", "--pick", "p", "--contract-change"]);
const s = JSON.parse(run("state.mjs", ["show", "--repo", repo]).stdout);
assert.equal(s.tasks[0].phase, "reviewed"); assert.equal(s.decisions[0].contractChange, true);
assert.equal(run("state.mjs", ["init", "--repo", repo]).status, 2);
ok("state init/add/set/decide round-trip, exclude written once");
assert.equal(run("state.mjs", ["init", "--repo", repo, "--run", "phase-1", "--spec", "p1"]).status, 0);
assert.equal(run("state.mjs", ["init", "--repo", repo, "--run", "phase-3", "--spec", "p3"]).status, 0);
assert.equal(JSON.parse(run("state.mjs", ["show", "--repo", repo, "--run", "phase-1"]).stdout).spec, "p1");
assert.equal(run("state.mjs", ["init", "--repo", repo, "--run", "../x"]).status, 2);
ok("parallel runs keep separate state");

// attribution sweep
const g = (...a) => spawnSync("git", a, { cwd: repo, encoding: "utf8" });
g("config", "user.email", "t@t"); g("config", "user.name", "t");
writeFileSync(join(repo, "f"), "1"); g("add", "f"); g("commit", "-qm", "base"); g("branch", "base");
writeFileSync(join(repo, "f"), "2"); g("commit", "-qam", "feat: x\n\nCo-Authored-By: Bot <b@b>");
writeFileSync(join(repo, "f"), "3"); g("commit", "-qam", "fix: y");
const tree = g("rev-parse", "HEAD^{tree}").stdout;
r = run("sweep-attribution.mjs", ["--base", "base", "--cd", repo]); assert.equal(r.status, 1); assert.match(r.stdout, /feat: x/);
r = run("sweep-attribution.mjs", ["--base", "base", "--cd", repo, "--fix"]); assert.equal(r.status, 0, r.stderr);
assert.equal(g("rev-parse", "HEAD^{tree}").stdout, tree); assert.doesNotMatch(g("log", "--format=%B", "base..HEAD").stdout, /Co-Authored/i);
assert.equal(run("sweep-attribution.mjs", ["--base", "base", "--cd", repo]).stdout.trim(), "clean");
ok("sweep detects, rewrites messages only, then clean");

// install / config wizard
{
  const dir = tmp(); const e = { ...env, LUDICROUS_SPEED_CONFIG: dir };
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "guided", "--scope", "user"], { env: e, input: "\n".repeat(40) });
  assert.equal(r.status, 0, r.stderr);
  const file = join(dir, "config.json");
  assert.ok(existsSync(file));
  const v = run("validate-config.mjs", ["--config", file], { env: e });
  assert.equal(v.status, 0, v.stderr);
  const c = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(c.tracker.type, "none");
  assert.equal(c.delegation.mode, "self");
  assert.equal(c.delegation.lanes.implement.length, 2);
  assert.equal(c.safety.noAdminMerge, true);
  ok("guided install with defaults writes a valid config");
}
{
  const dir = tmp(); const e = { ...env, LUDICROUS_SPEED_CONFIG: dir };
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "guided", "--scope", "user"], { env: e, input: "jira\nENG\n\n\ndevelop\n" + "\n".repeat(40) });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
  assert.equal(c.tracker.project, "ENG");
  assert.equal("initialStatus" in c.tracker, false);
  assert.equal(c.forge.trunk, "develop");
  ok("guided install asks jira project and trunk");
}
{
  const dir = tmp(); const e = { ...env, LUDICROUS_SPEED_CONFIG: dir };
  const file = join(dir, "config.json");
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "manual", "--scope", "user"], { env: e });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(c, DEFAULTS);
  assert.equal(run("validate-config.mjs", ["--config", file], { env: e }).status, 0);
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "manual", "--scope", "user"], { env: e, input: "n\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /kept existing config/);
  assert.ok(!existsSync(file + ".bak"));
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "manual", "--scope", "user", "--force"], { env: e });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(file + ".bak"));
  ok("manual install writes defaults and never overwrites without asking");
}
{
  const repo = tmp(); const e = { ...env, LUDICROUS_SPEED_CONFIG: tmp() };
  spawnSync("git", ["init", "-q"], { cwd: repo });
  r = run("install.mjs", ["--skills-dir", "none", "--mode", "guided", "--scope", "repo", "--repo", repo], { env: e, input: "\n".repeat(40) });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(readFileSync(join(repo, ".ludicrous-speed.json"), "utf8"));
  assert.equal("brief" in c, false);
  assert.equal("safety" in c, false);
  assert.equal(run("validate-config.mjs", ["--repo", repo], { env: e }).status, 0);
  ok("repo-scope config omits brief and safety and validates");
}
{
  const dir = tmp();
  r = run("install.mjs", ["--skills-dir", dir, "--mode", "skip"], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(dir, "ludicrous-speed", "SKILL.md")));
  assert.ok(existsSync(join(dir, "ludicrous-speed", "scripts", "install.mjs")));
  assert.ok(!existsSync(join(dir, "ludicrous-speed", ".git")));
  ok("installer copies the skill without .git");
}
// companion skills: a missing delegate is offered from its package; declining leaves it to validation
r = run("install.mjs", ["--skills-dir", "none", "--mode", "guided", "--scope", "user"], {
  env: { ...env, LUDICROUS_SPEED_CONFIG: tmp(), LUDICROUS_SPEED_SKILL_DIRS: tmp() },
  input: "\n".repeat(10) + "skills\n\n\ncodex-delegate\ncomplex\n" + "\n".repeat(10) + "n\nn\n",
});
assert.equal(r.status, 1); assert.match(r.stdout, /codex-delegate - amElnagdy\/delegate-skills/); assert.match(r.stdout, /codex-delegate is not installed/);
const { sourceOf } = await import("../scripts/install.mjs");
assert.equal(sourceOf("debate-review"), "amElnagdy/review-skills"); assert.equal(sourceOf("opencode-delegate"), "amElnagdy/delegate-skills"); assert.equal(sourceOf("x"), null);
ok("missing companion skills are offered from their package");
// scripts still run when reached through a symlink (symlinked skill installs)
const link = join(tmp(), "skill"); symlinkSync(join(here, ".."), link, "junction");
r = spawnSync(process.execPath, [join(link, "scripts", "validate-config.mjs")], { encoding: "utf8", env, cwd: tmp() });
assert.equal(r.status, 0, r.stderr); assert.ok(r.stdout.includes('"config"')); ok("scripts run through a symlinked path");
console.log(`\n${n} passed`);
