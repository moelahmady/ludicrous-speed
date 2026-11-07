# Phases 0–2: ingest, decompose, plan check-in

## 0. Ingest
Read the whole spec from its source (file, URL, Confluence page, Jira epic, GitHub issue). Use the
orchestrator's own tools for authenticated sources; if a tool for that source is missing, say so and ask for
the file instead of guessing. Write `.ludicrous-speed/spec.md` with:
- the acceptance criteria, numbered (`AC1`, `AC2`, ...);
- protected behaviour: what must not change, with the existing tests that guard it;
- open questions. Answer each one with the minimal reading of the spec and mark it `assumed`; they go in
  the plan check-in.

Run the `decompose` lane over this when it is not `self` on the orchestrator's own model; otherwise do it
yourself. Read the code the spec touches before you split it: never plan files you have not opened.

## 1. Decompose
Each task is one small PR:
- **Size**: inside `execution.taskSizeLines`. Bigger means split; smaller than the floor means merge with a neighbour.
- **Self-contained**: compiles and passes its own tests on top of its parents alone.
- **Fields**: `id`, `title`, `acceptance` (which ACs, with concrete examples), `files` (every file it
  creates or edits), `test` (the exact scoped command), `dependsOn`, `where` (which module or layer new code goes in).
- **Order**: schema/contracts first, then pure logic, then wiring, then entry points (HTTP, worker, UI).
- **Tests ship with the task** that adds the behaviour, never in a trailing "tests" task.

Record each with `state.mjs add`, then `state.mjs waves`. A wave is a set of tasks whose parents are all done.
- Tasks in one wave that share a file (`conflicts` in the output) must not run in parallel: add a
  `dependsOn` between them and recompute.
- A task with one parent stacks on that parent's branch.
- A task with several parents stacks on the last of them, after the others are merged into it (see execute.md).
- A task with no parent starts a new stack off `forge.trunk`. Parallel tasks are sibling stacks, not one long stack.

## 1b. Size check
At most `execution.fastLaneMaxTasks` tasks **per repo** and none on a risk path: follow [fast-lane.md](fast-lane.md) and
skip phases 2–7. That path ships one PR per repo, never a stack. Otherwise continue.

## 2. Plan record (no stop)
Write the plan to `.ludicrous-speed/plan.md` and (when a tracker is set) as a comment on the parent ticket, then continue immediately. It contains:
- the task table (id, title, ACs, files, depends, est. lines);
- the waves, and for each task "new stack off trunk" or "stacked on Tn";
- risk paths: money, auth, migrations, concurrency, multi-tenant, data deletion. These tasks also get a
  review from `reviewMain` before their PR opens, not only after, and the deep review in phase 5b;
- the debated answer to each open question, with the debater's strongest objection;
- the tracker, forge and lanes from the resolved config.

Open questions are settled with the debater (decisions.md) before execution, not with the user. The plan record is informational; never wait for a reply to it.