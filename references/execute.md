# Phases 3–4: tickets, then waves

## 3. Tickets
Follow `adapters/trackers/<tracker.type>.md`. One parent (epic or tracking issue) plus one child per task.
Store each key with `state.mjs set --ticket`. Branch: `<key>-<slug>` (or `ls/<id>-<slug>` with tracker `none`).

## 4. Waves
For each wave, start up to `execution.maxParallel` tasks at once; queue the rest.

Per task:
1. **Worktree.** `git worktree add <worktreeRoot>/<branch> -b <branch> <base>`. `<base>` is `forge.trunk`
   for a root task, the parent's branch otherwise. With several parents: base on one and `git merge` the
   others' branches in first; on conflict, resolve it yourself before dispatch. Then run each
   `execution.postWorktree` command in the worktree, with `{root}` replaced by the primary checkout's
   absolute path written with forward slashes (valid on Windows too). Never copy dependency folders.
2. **Brief.** Fill [brief-template.md](brief-template.md) (task-from-spec mode). Write it to the run's
   out-dir, e.g. `.ludicrous-speed/<run-id>/runs/<id>/hop-<n>/brief.md`, not inside the worktree.
3. **Dispatch** (two calls, always):
   ```bash
   node <skill-dir>/scripts/dispatch.mjs --lane implement --hop <n> --brief <brief> --cd <worktree> --out-dir <dir>
   node <skill-dir>/scripts/watch.mjs --out-dir <dir>     # the tracked background job
   ```
   Exit 3 from dispatch means the hop is `self`: run it as your own subagent on the printed model, with the
   brief as its prompt, in that worktree.
4. **Act on `next.action`** from the watcher:
   - `review`: go to step 5.
   - `next-lane`: `state.mjs set --hop n+1` and dispatch again with the same brief. Dispatch exit 4 means
     the chain is exhausted: do the task yourself, and say so once in the report.
   - `redispatch`: same hop, detached again.
   - `stop`: read the run's log and the tree, then decide (see decisions.md if it is a judgment call).
5. **Verify yourself**, in the worktree: `gates.lint` on the touched files, the task's `test`, every
   `gates.guards`. Read the whole diff against the brief: files outside `files`, weakened tests, stubbed
   behaviour, a `TODO` where logic should be. A failure goes back as a fix brief (fix mode, quoting the
   failure) to the same hop. Two failed fix rounds on the same problem: call it a decision (decisions.md).
6. **Commit.** Message describes only the change, prefixed with the ticket key. Then
   `node <skill-dir>/scripts/sweep-attribution.mjs --base <base> --cd <worktree>`; it must print `clean`
   (use `--fix` if not, then re-check).
7. **Push and open the layer PR** through `adapters/forges/<forge.stacks>.md`. Body: the task's ACs,
   what was verified and how (evidence level), and a **Decisions** section. No reviewers.
8. `state.mjs set --phase pr-open --pr <url>`, then phase 5 for this task (review-triage.md). A child
   task's wave starts only when all its parents are `reviewed`.

Children whose parent gets a fix in review: rebase or restack them (forge adapter) before they continue.
