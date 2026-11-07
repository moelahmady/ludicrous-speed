# Config

Location: `~/.config/ludicrous-speed/config.json` (`%APPDATA%\ludicrous-speed\config.json` on Windows,
or `$LUDICROUS_SPEED_CONFIG/config.json`). Per-repo override: `<repo>/.ludicrous-speed.json`, deep-merged
on top. Both are optional. `scripts/validate-config.mjs` prints the resolved result.
`scripts/install.mjs` writes either file for you: `guided` asks a question per key, `manual` writes a starter
with every default to edit by hand.

| Key | Default | Notes |
|---|---|---|
| `tracker.type` | `none` | `jira` (needs `project`, optional `initialStatus`, `epicKey`), `github`, `none` |
| `forge.type` / `trunk` / `stacks` | `github` / `main` / `plain` | `stacks`: `gh-stack` (needs the `gh stack` extension) or `plain` (rebased branches, `--base` on PRs). Optional `host` for GitHub Enterprise |
| `gates.lint` | `null` | `{files}` is replaced with the touched files |
| `gates.scopedTests` | `null` | `{tests}` is replaced with the task's test targets |
| `gates.guards` | `[]` | extra commands that run on every layer |
| `gates.fullSuite` | `null` | run once, at consolidation only |
| `execution.maxParallel` | `3` | concurrent implementer runs |
| `execution.taskSizeLines` | `[50, 300]` | target diff size per task |
| `execution.fastLaneMaxTasks` | `1` | per repo: a ticket this small in every repo it touches (and off risk paths) takes the fast lane and ships one PR per repo, no stack; `0` disables it |
| `execution.worktreeRoot` | `.worktrees` | inside the repo, added to `.git/info/exclude` |
| `execution.postWorktree` | `[]` | commands run in each new worktree (`{root}` = primary checkout), e.g. link a shared venv |
| `delegation` | self mode | see below |
| `brief.*` | `oneShot: true, maxTestRuns: 2, noAttribution: true` | repo override may only tighten |
| `review.perLayer` | `lanes` | `lanes` = `reviewMain` then `reviewDebate`; `debate-review` = run that skill with `--dry-run` |
| `review.deep` | `null` | optional `{ "command": "deep-review", "args": "no-debate" }`: a command or skill run on every layer PR after phase 5, before the review queue (full pipeline only) |
| `review.fixSeverities` | `["critical","important"]` | lower severities are listed, not fixed |
| `finish.default` | `fold` | `fold` (layers merged top-to-bottom into the bottom PR), `consolidate` (new combined branch) or `merge-stack` (user merges) |
| `finish.mergeOnGreen` | `false` | `true` merges the final PR into `forge.trunk` once every check passes; never develop/main/stable |
| `safety.*` | all `true` | `noAdminMerge`, `noReviewers`, `attributionSweep`; repo override may only tighten |

## `delegation` (optional)

- Omit it: every lane runs as the orchestrator's own subagent (`mode: "self"`) with default models.
- `mode: "self"`: every lane entry is `{ "via": "self", "model": "<model>" }`. One provider does everything
  with different models.
- `mode: "skills"`: a lane entry is `{ "via": "<delegate-skill>", "lane": "<that skill's lane>" }`. The
  relay resolves model and effort from its own lane config; `model` here is an optional override. Mix freely:
  any entry may still be `via: "self"`.
- `implement` (and any lane) may be an array: the fallback chain, tried in order by `dispatch.mjs --hop N`.
- `decide: { "use": "reviewDebate" }` reuses a lane by name.
- `requires` lists every delegate skill a lane uses; startup fails if one is missing and names the lane.
  `<cli>-delegate` skills come from `amElnagdy/delegate-skills`, `debate-review` from `amElnagdy/review-skills`;
  `scripts/install.mjs` offers to install missing ones with `npx skills`.
- `fallbackOn`: `failed-no-files` and/or `usage-limit`. A run that touched files is always reviewed, never
  replayed. An `aborted` run (killed from outside) re-dispatches the same hop.
- `reviewDebate` must differ from `reviewMain` in provider or model.

Examples: [`examples/multi-provider.json`](../examples/multi-provider.json),
[`examples/single-provider.json`](../examples/single-provider.json).
