#!/usr/bin/env node
// Refuse to push AI attribution. Scans every commit message in <base>..HEAD.
//   node sweep-attribution.mjs --base origin/main [--cd <repo>] [--fix]
// Prints "clean" and exits 0, or lists offending commits and exits 1. --fix rewrites only the
// messages (never content) of commits in the range, then proves the tree is unchanged.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { args, die, git, isMain } from "./lib.mjs";

export const ATTRIBUTION = /^(co-authored-by:.*|.*generated with .*|.*🤖.*|claude-session:.*)$/im;
const STRIP = /^(co-authored-by:|claude-session:).*$|^.*generated with \[?claude code.*$|^.*🤖.*$/gim;

if (isMain(import.meta.url)) {
  const a = args();
  if (!a.base) die("missing --base", 2);
  const cd = resolve(a.cd || ".");
  const shas = git(cd, "rev-list", "--reverse", `${a.base}..HEAD`).split("\n").filter(Boolean);
  const bad = shas.filter((s) => ATTRIBUTION.test(git(cd, "log", "-1", "--format=%B", s)));
  if (!bad.length) { console.log("clean"); process.exit(0); }
  if (!a.fix) {
    for (const s of bad) console.log(`${s.slice(0, 10)}  ${git(cd, "log", "-1", "--format=%s", s)}`);
    console.log("STOP: strip attribution before pushing (re-run with --fix)");
    process.exit(1);
  }
  if (git(cd, "status", "--porcelain", "--untracked-files=no")) die("tracked changes present; commit or stash first", 2);
  const before = git(cd, "rev-parse", "HEAD^{tree}");
  // Replay the range, rewriting messages only. Merges in the range are refused rather than flattened.
  if (git(cd, "rev-list", "--merges", `${a.base}..HEAD`)) die("range contains merge commits; fix those messages by hand", 2);
  const branch = git(cd, "rev-parse", "--abbrev-ref", "HEAD");
  let parent = git(cd, "rev-parse", shas.length ? `${shas[0]}^` : "HEAD");
  for (const s of shas) {
    const msg = git(cd, "log", "-1", "--format=%B", s).replace(STRIP, "").replace(/\n{3,}/g, "\n\n").trim() + "\n";
    const env = { ...process.env };
    for (const [k, f] of [["GIT_AUTHOR_NAME", "%an"], ["GIT_AUTHOR_EMAIL", "%ae"], ["GIT_AUTHOR_DATE", "%aD"]]) env[k] = git(cd, "log", "-1", `--format=${f}`, s);
    const r = spawnSync("git", ["commit-tree", `${s}^{tree}`, "-p", parent], { cwd: cd, input: msg, encoding: "utf8", env });
    if (r.status !== 0) die(r.stderr, 1);
    parent = r.stdout.trim();
  }
  git(cd, "update-ref", `refs/heads/${branch}`, parent);
  git(cd, "reset", "--hard", parent);
  const after = git(cd, "rev-parse", "HEAD^{tree}");
  if (before !== after) die(`tree changed (${before} -> ${after}); restore with git reflog`, 1);
  console.log(`rewrote ${shas.length} commit(s); tree unchanged. Push with --force-with-lease.`);
}
