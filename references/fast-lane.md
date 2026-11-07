# Fast lane: a small ticket, not a full spec

Chosen in phase 1, never by the user: when, **in every repo the ticket touches**, the change fits in at most
`execution.fastLaneMaxTasks` tasks (default 1, counted per repo) and nothing is on a risk path (money, auth,
migrations, concurrency, multi-tenant, data deletion).

**A fast ticket ships exactly one PR per repo.** Never a stack, never layer PRs. A ticket that needs an API
change and an SPA change gets one API PR and one SPA PR. If one repo's part is bigger than one task, merge its
tasks into that repo's single branch (implemented in sequence on the same branch) rather than stacking them.

## Input
A ticket key or URL is a valid spec (`/ludicrous-speed ENG-1234`, a GitHub issue URL). Read it through the
tracker adapter's read path; its description and acceptance criteria are the spec. Read the code it touches.

## Flow
1. **One-line plan, no stop.** Print `fast lane: <task>, files <...>, test <cmd>, going` and continue. The
   ticket handed over is the approval. A risk-path task is never fast-laned: it takes the full pipeline (which
   also does not stop).
2. **No new tickets.** Use the given key for the branch (`<KEY>-<slug>`) and PR title. With a spec and no
   ticket, create one ticket only if `tracker.type` is not `none`.
3. **Execute** exactly as execute.md steps 1–7, once per repo: one worktree per repo off that repo's
   `forge.trunk`, brief, detached dispatch + watcher, fallback chain, gates re-run yourself, diff read, commit,
   attribution sweep, push. Repos run in parallel. When the SPA depends on a new API field, brief the SPA
   against the API contract you defined; do not wait for the API PR to merge.
4. **One PR per repo to its `forge.trunk`**, not a stack. No reviewers. Each PR body links the other
   repo's PR.
5. **Review** per review-triage.md phase 5: debate-review (or the two lanes), fix Critical/Important,
   re-verify, push. Mid-task decisions go to the debater (decisions.md), never to the user.
6. **One report:** every repo's PR link, triage table, decisions, evidence levels. Post the final summary comment on the ticket (consolidate.md section 8).
   Remove the worktree once the PR is pushed and clean. No review queue, no consolidation.

There is no stop. The merge follows `finish.mergeOnGreen` (trunk only).

## Promotion
If execution shows a repo's part is bigger than `fastLaneMaxTasks` tasks (the brief cannot stay within
`taskSizeLines`), or a risk path appears, stop fast-laning: re-run phase 1 on the ticket and continue on the full pipeline.
