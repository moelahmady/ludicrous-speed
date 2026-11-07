#!/usr/bin/env node
// Dispatch one brief to one hop of a lane, DETACHED, and return at once.
// Pair it with watch.mjs (a separate, tracked call) to get the completion signal.
// Detaching uses child_process.spawn({ detached: true }) + unref(): its own process group on
// macOS/Linux/WSL and its own console-less process on Windows, so a kill of the launching shell's
// group does not reach the relay. No setsid, nohup or shell needed.
//
//   node dispatch.mjs --lane implement --hop 0 --brief <file> --cd <repo-or-worktree> --out-dir <dir>
//          [--read-only] [--config <file>] [--dry-run]
//
// Exit 0: dispatched (or dry-run printed). Exit 3: the hop is a "self" lane; the orchestrator must
// run it as its own subagent with the printed model. Exit 4: no such hop (fallback chain exhausted).
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, openSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { args, die, findSkill, isMain } from "./lib.mjs";
import { load, loadFile } from "./validate-config.mjs";

export function laneHops(cfg, name) {
  let l = cfg.delegation.lanes[name];
  if (l?.use) l = cfg.delegation.lanes[l.use];
  if (!l) throw new Error(`no lane ${name}`);
  return [].concat(l);
}

export function relayCommand(hop, { brief, cd, outDir, readOnly }) {
  const skill = findSkill(hop.via);
  if (!skill) throw new Error(`skill ${hop.via} is not installed`);
  const relay = join(skill, "scripts", "relay.mjs");
  if (!existsSync(relay)) throw new Error(`${hop.via} has no scripts/relay.mjs`);
  // --lane is the integration point: each relay resolves its own model/effort dials from its lane config.
  const argv = [relay, "--brief", brief, "--cd", cd, "--out-dir", outDir];
  if (hop.lane) argv.push("--lane", hop.lane);
  if (hop.model) argv.push("--model", hop.model);
  if (readOnly) argv.push("--read-only");
  return argv;
}

if (isMain(import.meta.url)) {
  const a = args();
  for (const k of ["lane", "brief", "cd", "out-dir"]) if (!a[k]) die(`missing --${k}`, 2);
  const cfg = (a.config ? loadFile(resolve(a.config)) : load(resolve(a.cd))).cfg;
  const hops = laneHops(cfg, a.lane);
  const i = Number(a.hop || 0);
  const hop = hops[i];
  if (!hop) { console.log(JSON.stringify({ exhausted: true, lane: a.lane, hops: hops.length })); process.exit(4); }
  const outDir = resolve(a["out-dir"]);
  mkdirSync(outDir, { recursive: true });
  const brief = join(outDir, "brief.md");
  if (resolve(a.brief) !== brief) copyFileSync(resolve(a.brief), brief);
  if (hop.via === "self") {
    console.log(JSON.stringify({ self: true, lane: a.lane, hop: i, model: hop.model, persona: hop.persona || null, brief, outDir }));
    process.exit(3);
  }
  const argv = relayCommand(hop, { brief, cd: resolve(a.cd), outDir, readOnly: !!a["read-only"] });
  const record = { lane: a.lane, hop: i, via: hop.via, command: [process.execPath, ...argv], outDir };
  if (a["dry-run"]) { console.log(JSON.stringify({ dryRun: true, ...record }, null, 2)); process.exit(0); }
  const log = openSync(join(outDir, "relay.log"), "a");
  const child = spawn(process.execPath, argv, { detached: true, stdio: ["ignore", log, log], windowsHide: true });
  child.unref();
  writeFileSync(join(outDir, "dispatch.json"), JSON.stringify({ ...record, pid: child.pid, at: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify({ dispatched: true, pid: child.pid, ...record }));
}
