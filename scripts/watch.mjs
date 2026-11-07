#!/usr/bin/env node
// Block until <out-dir>/result.json exists, then print it plus the next action. Run this as the
// tracked background job (or in the foreground on orchestrators without background jobs).
//   node watch.mjs --out-dir <dir> [--interval 5] [--max 0]   (--max seconds, 0 = no limit)
// Exit 0 when a result landed, 5 when --max elapsed with no result (inspect the relay, it may be hung).
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { args, die, isMain, nextAction } from "./lib.mjs";

// Provider errors (quota, auth) often appear only in the relay's event stream, not in its summary.
export function lastErrors(file) {
  if (!file || !existsSync(file)) return "";
  return readFileSync(file, "utf8").split(/\r?\n/).slice(-200).filter((l) => /"type":"error"/.test(l))
    .map((l) => { try { const e = JSON.parse(l).error; return `${e?.type || ""} ${e?.message || ""} ${e?.status || ""}`; } catch { return l.slice(0, 300); } })
    .join("\n");
}

if (isMain(import.meta.url)) {
  const a = args();
  if (!a["out-dir"]) die("missing --out-dir", 2);
  const file = join(resolve(a["out-dir"]), "result.json");
  const interval = Number(a.interval || 5) * 1000, max = Number(a.max || 0) * 1000, start = Date.now();
  const tick = () => {
    if (existsSync(file)) {
      let result;
      try { result = JSON.parse(readFileSync(file, "utf8")); } catch { return setTimeout(tick, 1000); } // still being written
      result.errorText = lastErrors(result.eventsPath || join(resolve(a["out-dir"]), "events.jsonl"));
      console.log(JSON.stringify({ result, next: nextAction(result) }, null, 2));
      return;
    }
    if (max && Date.now() - start > max) { console.log(JSON.stringify({ timedOut: true, file })); process.exit(5); }
    setTimeout(tick, interval);
  };
  tick();
}
