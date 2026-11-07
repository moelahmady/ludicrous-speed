---
name: ludicrous-speed
description: >-
  Full-speed spec-to-PRs pipeline. Takes a TRD/spec, breaks it into small tasks, files them in the
  user's tracker (Jira, GitHub Issues, or none), implements independent tasks in parallel through
  delegate implementers (or the orchestrator's own subagents), opens one small stacked PR per task,
  debate-reviews and fixes every layer, then hands the user a review queue and an option to consolidate
  the stack into one PR. A small ticket takes a fast lane: one PR per repo. Once invoked it runs to the final PRs with no
  stops: every question is settled with the debater on the recommended option. Use when the user says "ludicrous speed", "go to plaid", "/ludicrous-speed", passes a
  ticket key/URL or a spec/TRD, or asks to take work all the way to reviewed PRs. DO NOT USE when the user
  wants to approve every step.
license: MIT
compatibility: Cross-platform (macOS, Linux, WSL, Windows). Requires git, Node 18+, and a forge CLI (`gh`, optionally the `gh stack` extension). Every script is a Node built-ins-only .mjs, so no bash, setsid or coreutils are assumed. Delegate skills (opencode-delegate, claude-delegate, codex-delegate, ... from amElnagdy/delegate-skills; debate-review from amElnagdy/review-skills) are optional and declared per lane in config; scripts/install.mjs offers to install missing ones.
metadata:
  version: 0.1.0
---

# Ludicrous Speed

You are the **orchestrator**. You read the spec, plan, decide, verify and land. Implementers type the code.
Reviewers argue. You never hand judgment to them and you never take their report as proof.

Trust posture: the scripts here are Node built-ins only (no shell-specific code), make no network calls of their own and
never commit. They shell out to `git`, the forge CLI and the delegate relays you configured. Committing,
pushing and opening PRs is always you, after you read the diff and re-run the gates.

## Before anything: load and validate config

First-time setup (installs the skill and writes the config by guided questions or as a starter file):
`node <skill-dir>/scripts/install.mjs`. See README.md.

```bash
node <skill-dir>/scripts/validate-config.mjs --repo <repo-root>
```

It merges `~/.config/ludicrous-speed/config.json` with `<repo>/.ludicrous-speed.json`, checks the schema,
checks every skill named in `delegation.requires` is installed, refuses a debater that equals the main
reviewer, and refuses a repo override that loosens `brief` or `safety`. It prints the resolved config as
JSON. Fix what it reports; do not work around it. No config at all is valid: everything runs in `self` mode
with the defaults in [references/config.md](references/config.md).

Then initialise state (also adds `.ludicrous-speed/` and the worktree root to `.git/info/exclude`):

```bash
node <skill-dir>/scripts/state.mjs init --repo <repo-root> --run <run-id> --spec <path-or-url> --worktree-root <execution.worktreeRoot>
```

## The pipeline — no stops once invoked

| # | Phase | Read | Stops? |
|---|---|---|---|
| 0 | **Ingest** the spec (file, URL, Confluence, Jira epic or ticket, GitHub issue). An epic that already has stories switches to [epic-input.md](references/epic-input.md) (stories are the plan; no new stories). Extract acceptance criteria and protected (unchanged) behaviour. | [decompose.md](references/decompose.md) | no |
| 1 | **Decompose** into tasks of `execution.taskSizeLines`, each with files, acceptance, scoped test command, `dependsOn`. Compute waves. | [decompose.md](references/decompose.md) | no |
| 1b | **Size check**: at most `execution.fastLaneMaxTasks` tasks per repo and no risk path → one PR per repo via [fast-lane.md](references/fast-lane.md) instead of phases 2–7. | [fast-lane.md](references/fast-lane.md) | no |
| 2 | **Plan record**: post the DAG, waves, risk paths and assumed answers (debated) to the run log and the parent ticket; continue at once. | [decompose.md](references/decompose.md) | no |
| 3 | **File tickets** through the tracker adapter; keys go into branch and PR names. | `adapters/trackers/<type>.md` | no |
| 4 | **Execute waves**: worktree per task, brief, dispatch, verify, commit, sweep, push, layer PR. | [execute.md](references/execute.md), [brief-template.md](references/brief-template.md) | **no** — decisions go to the debater |
| 5 | **Review every layer**: per-layer review, fix Critical/Important, re-verify, push. | [review-triage.md](references/review-triage.md) | no |
| 5b | **Deep review** (when `review.deep` is set): run the user's deep-review command on every layer PR bottom-up, verify its fixes, push, restack. | [review-triage.md](references/review-triage.md) | no |
| 6 | **Review report** (not a wait): PRs bottom-up, triage tables, decisions log, evidence levels. | [review-triage.md](references/review-triage.md) | no |
| 7 | **Finish** per `finish.default`: fold the stack top-to-bottom into one PR per repo, run the full gates, and merge to trunk on green CI when `finish.mergeOnGreen` is true. | [consolidate.md](references/consolidate.md) | no |
| 8 | **Cleanup + final summary**: remove task worktrees; post a final summary comment (PR links, what was implemented per rule, decisions, deferrals, evidence) on every ticket and on the spec page; one closing report. | [consolidate.md](references/consolidate.md) | no |

Invoking the skill pre-authorises the whole run. Never ask the user anything until the final report: not
"proceed?", "commit?", "push?", "open the PR?", "run the review?", "which option?", nor a scope or
contract question. Every such question goes to the debater (decisions.md) and the run takes the recommended
option, logs it, and flags it in the final report.

## Every decision: the debater decides with you, never the user

When any choice comes up, in any phase (plan assumptions, ambiguous spec, an implementer deviation, two valid
designs, a contract conflict with an existing test, a data or schema question), follow [decisions.md](references/decisions.md): frame options with your
minimal pick, one round against the `decide` lane (two if disagreed), take the logical minimal option,
log it. Never stop for the user here.

**Hard limits that still hold without asking** (they are not questions, they are refusals):
- No write to production or live customer data, and no outward action beyond the run's PRs, tickets and
  comments. Read-only checks of a customer system that another session or the user must approve are skipped
  and reported as "not verified", never waited on.
- No admin merge, no bypassing branch protection, no merge to develop/main/stable (trunk only, and only when
  `finish.mergeOnGreen` is true).
- An existing test or scenario is changed only when the debated decision is that the ticket amends that
  contract; never to make a failure go away. Each such change is listed ⚠ in the final report and the PR body.

## Hard rules (every phase, every lane)

- Briefs are self-contained, one-shot, name the exact scoped test command, cap test runs at
  `brief.maxTestRuns`, and carry the no-attribution line verbatim. See [brief-template.md](references/brief-template.md).
- Dispatch is always detached plus a separate watcher (`scripts/dispatch.mjs` + `scripts/watch.mjs`). Read `result.json` before
  theorising about a failure.
- A delegate's "tests pass" is not evidence. Re-run the gates yourself on the real machine.
- Run `node scripts/sweep-attribution.mjs --base <base>` before every push; it must print `clean`.
- Never admin-merge, never request reviewers (unless `safety.noReviewers` is false), never `--no-verify`.
- Report evidence honestly: live run, unit tests, CI, or code inspection are different claims.
- Repo instruction files (`CLAUDE.md`, `AGENTS.md`) outrank this skill where they are stricter.

## Parallel runs

Pick a short `--run <run-id>` per run (e.g. the epic key or `phase-1`) and pass it to every `state.mjs` call;
put run artifacts under `.ludicrous-speed/<run-id>/`. Parallel runs in the same repo then never share state.
Task branches and worktrees are named per ticket key, so they don't collide either.

## Resume

`node <skill-dir>/scripts/state.mjs show --repo <repo-root> --run <run-id>` prints every task's phase, branch, PR and
review status. Continue from the first task that is not `reviewed`; never redo a `reviewed` task.

## Orchestrator portability

| Claude Code | Elsewhere (Codex, others) |
|---|---|
| `Agent({ model })` for a `self` lane | the orchestrator's own agents, or `claude-delegate` with that model |
| `Bash run_in_background` watcher | foreground `node scripts/watch.mjs --out-dir <dir>` |
| Jira via Atlassian MCP | needs that orchestrator's own MCP; if absent, say so and use tracker `none` |

## Self-test

`node <skill-dir>/tests/selftest.mjs` checks the scripts offline (config rules, dispatch resolution,
fallback decisions, waves, state, attribution sweep). It makes no delegate runs and no network calls.
