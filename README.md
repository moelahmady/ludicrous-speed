# Ludicrous Speed

A spec-to-PRs pipeline for AI coding agents (Claude Code, Codex and other agents that load `SKILL.md` skills).

You give it a TRD, spec, Jira epic or ticket, or GitHub issue. It splits the work into small tasks, files
them in your tracker, implements independent tasks in parallel, opens one small stacked PR per task, reviews
and fixes every layer, and hands you a review queue. At the end it can fold the stack into a single PR. A small
ticket takes a **fast lane** and ships one PR per repo instead of a stack.

Once you invoke it, it does not stop to ask you anything. Each judgment call goes to a second "debater" model,
the run takes the recommended option, and the final report lists every decision it made.

---

## Contents

- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [Safety rules](#safety-rules)
- [Scripts](#scripts)
- [Resume and parallel runs](#resume-and-parallel-runs)
- [Self-test](#self-test)
- [Repository layout](#repository-layout)
- [Troubleshooting](#troubleshooting)

---

## How it works

The agent running the skill is the **orchestrator**. It reads the spec, plans, decides, verifies and lands
the work. **Implementers** write the code: the orchestrator's own subagents, or delegate CLIs such as
OpenCode, Claude or Codex. **Reviewers** argue over the result. The orchestrator never treats an implementer's
"tests pass" as proof. It re-runs the gates itself.

| # | Phase | What happens |
|---|---|---|
| 0 | **Ingest** | Reads the spec from a file, URL, Confluence, a Jira epic or ticket, or a GitHub issue. Pulls out numbered acceptance criteria and the behaviour that must not change. An epic that already has stories uses those stories as the plan. |
| 1 | **Decompose** | Splits the work into tasks of `execution.taskSizeLines` (default 50–300 lines). Each task gets files, acceptance criteria, a scoped test command and `dependsOn`. Waves are computed from the dependency graph. |
| 1b | **Size check** | If each repo needs at most `execution.fastLaneMaxTasks` tasks and nothing touches a risk path, the run takes the fast lane: one PR per repo. |
| 2 | **Plan record** | Posts the DAG, waves, risk paths and assumed answers to the run log and the parent ticket, then keeps going. |
| 3 | **File tickets** | Creates tickets through the tracker adapter (Jira, GitHub Issues or none). Ticket keys go into branch and PR names. |
| 4 | **Execute waves** | For each task: a worktree, a brief, a detached dispatch, verification, commit, attribution sweep, push, and a layer PR. |
| 5 | **Review every layer** | Each layer is reviewed (main reviewer, then an adversarial debater). Critical and Important findings get fixed, re-verified and pushed. |
| 5b | **Deep review** | Optional (`review.deep`). Runs your own deep-review command on every layer PR, bottom-up. |
| 6 | **Review report** | PRs bottom-up, triage tables, the decisions log, and how each check was verified. |
| 7 | **Finish** | `fold` (default) merges the layers top to bottom into the bottom PR. `consolidate` builds a new combined branch. `merge-stack` leaves merging to you. It can merge to trunk on green CI if you turn on `finish.mergeOnGreen`. |
| 8 | **Cleanup** | Removes worktrees and posts a final summary on every ticket and on the spec page. |

The full pipeline instructions live in [`SKILL.md`](SKILL.md) and [`references/`](references/).

---

## Requirements

- **git**
- **Node.js 18+** (every script uses Node built-ins only, with no npm dependencies)
- **GitHub CLI** `gh`, authenticated (`gh auth login`)
- Optional: the [`gh stack`](https://github.com/github/gh-stack) extension if you set `forge.stacks: "gh-stack"`
- Optional companion skills, needed only if your config routes a lane to them (the installer offers to install
  any that are missing):
  - [`amElnagdy/delegate-skills`](https://github.com/amElnagdy/delegate-skills): the `<cli>-delegate`
    implementers (`opencode-delegate`, `claude-delegate`, `codex-delegate`, `cursor-delegate`, and others), plus
    `delegate-setup` for configuring their lanes
  - [`amElnagdy/review-skills`](https://github.com/amElnagdy/review-skills): `debate-review` (two-model PR
    review, used by `review.perLayer: "debate-review"`) and `babysit-pr`
- Optional: the Atlassian MCP connected to your agent, if you use Jira as the tracker

It runs on macOS, Linux, WSL and Windows. No bash, `setsid` or coreutils are assumed.

---

## Installation

### Option A: `npx skills` (recommended)

```bash
npx skills@latest add moelahmady/ludicrous-speed -g
```

The [`skills`](https://www.npmjs.com/package/skills) CLI clones the repo, finds `SKILL.md` at the root and
copies the skill into your agent's skills folder. It asks which agents to install for; `-a claude-code` skips
that question. `-g` installs it for your user (`~/.claude/skills/`). Leave out `-g` to install it into the
current project only (`./.claude/skills/`). This repository is
private, so your git credentials need read access to it. Running `gh auth login` and then `gh auth setup-git`
is enough.

Then configure it (see [Configuration](#configuration)):

```bash
node ~/.claude/skills/ludicrous-speed/scripts/install.mjs --skills-dir none
```

`--skills-dir none` skips the copy step, because `npx skills` already installed the files. If you installed
for a different agent, swap `~/.claude/skills` for that agent's skills folder.

### Option B: clone and run the installer

```bash
git clone https://github.com/moelahmady/ludicrous-speed.git
```

```bash
node ludicrous-speed/scripts/install.mjs
```

The installer first asks where to install the skill:

| Choice | Path |
|---|---|
| Claude Code (default) | `~/.claude/skills/ludicrous-speed` |
| Codex | `~/.codex/skills/ludicrous-speed` |
| Other agents | `~/.agents/skills/ludicrous-speed` |
| custom | any directory you type |
| none | skip the copy (configure only) |

It copies everything except `.git`, `.ludicrous-speed`, `.worktrees`, `.delegate-notes` and `node_modules`.
If the skill is already installed there, it asks before replacing it. Then it moves on to configuration.

### Companion skills (delegates and debate review)

If the config you write names delegate or debate skills that aren't installed, the installer lists them and
offers to install them with `npx skills`:

```text
These skills are named in the config but not installed:
  codex-delegate - amElnagdy/delegate-skills
  debate-review - amElnagdy/review-skills
Install them now with npx skills? [Y/n]
```

It runs `npx skills@latest add <package> -g -y -s <skills> [-a claude-code|codex]`, using the agent that matches
the skills folder you picked. To install them yourself:

```bash
npx skills@latest add amElnagdy/delegate-skills -g -s opencode-delegate claude-delegate codex-delegate delegate-setup
```

```bash
npx skills@latest add amElnagdy/review-skills -g -s debate-review
```

Each delegate skill drives its own CLI (`opencode`, `claude`, `codex`, ...), so install and sign in to that CLI
too. `delegate-setup` sets up the lanes (such as `implement` or `review-debate`) that your config refers to.

### Updating

Run `npx skills@latest add moelahmady/ludicrous-speed` again, or `git pull` and re-run the installer
(answer **yes** to "Replace it?"). Your config lives outside the skill folder, so updates leave it alone.

---

## Configuration

Config is **optional**. With no config, every lane runs on the orchestrator's own subagents (`self` mode)
with the defaults below.

### Running the configurator

```bash
node <skill-dir>/scripts/install.mjs
```

It asks **how** you want to configure:

| Mode | What it does |
|---|---|
| **guided** (default) | Asks questions one by one (tracker, trunk, gates, parallelism, which model or delegate handles each lane, review and finish options), then validates and writes the config file for you. Press Enter to take the `[default]` shown. |
| **manual** | Writes a starter config with every default filled in, then tells you where it is so you can edit it by hand. See [`references/config.md`](references/config.md) and [`examples/`](examples/). |
| **skip** | Writes nothing. Everything runs in `self` mode with defaults. |

Then it asks **where** the config should live:

| Scope | File | Use for |
|---|---|---|
| **user** (default) | `~/.config/ludicrous-speed/config.json`, or `%APPDATA%\ludicrous-speed\config.json` on Windows, or `$LUDICROUS_SPEED_CONFIG/config.json` | Your defaults for every repo |
| **repo** | `<repo>/.ludicrous-speed.json` | Per-repo overrides, deep-merged on top of the user config |

If the file already exists, it asks before overwriting and keeps a `.bak` copy. Before writing, it validates
the result with the same rules as `validate-config.mjs` and shows any problem.

#### Flags (each one skips its question)

```text
node scripts/install.mjs [--skills-dir <dir>|none] [--mode guided|manual|skip]
                         [--scope user|repo] [--repo <dir>] [--force] [--no-companions]
```

`--no-companions` skips the offer to install missing delegate or debate skills.

Example: a fully non-interactive starter config:

```bash
node scripts/install.mjs --skills-dir none --mode manual --scope user
```

#### What guided mode asks

1. **Tracker**: `jira` (project key, optional initial status and epic key), `github` or `none`
2. **Trunk branch** that PRs target (default `main`)
3. **Stacks**: `plain` (rebased branches, plain `gh`) or `gh-stack`
4. **GitHub Enterprise host** (blank means github.com)
5. **Gates**: lint command (`{files}` = touched files), scoped test command (`{tests}` = test targets), extra
   guard commands, and the full-suite command that runs once at the end
6. **Execution**: max parallel implementer runs, and the fast-lane task limit (`0` turns the fast lane off)
7. **Delegation**:
   - `self`: pick a model for decompose and implement, plus a fallback implement model (type `none` for no fallback)
   - `skills`: shows the delegate skills it found, then for each lane asks `self` + model, or a delegate
     skill + that skill's lane. `implement` can be a fallback chain of several hops. Any `<cli>-delegate` from
     `amElnagdy/delegate-skills` works, even one that isn't installed yet.
8. **Per-layer review**: `lanes` (main reviewer, then debater) or the `debate-review` skill from `amElnagdy/review-skills`
9. **Deep review** command for every layer PR (optional)
10. **Finish**: `fold`, `consolidate` or `merge-stack`, and whether to merge to trunk on green CI
11. **Missing companion skills**: offers to install them (see [Companion skills](#companion-skills-delegates-and-debate-review))

`brief.*` and `safety.*` are not asked. They keep their strict defaults (see [Safety rules](#safety-rules)).
In repo scope they are left out entirely, because a repo override may only tighten them.

### Checking a config

```bash
node <skill-dir>/scripts/validate-config.mjs --repo <repo-root>
```

This prints the merged config as JSON, or lists every problem and exits 1. It refuses:

- a lane that uses a delegate skill that is not installed or not listed in `delegation.requires`
- a `reviewDebate` lane that resolves to the same provider and model as `reviewMain`
- a repo override that loosens `brief` or `safety`
- unknown tracker, forge or stack types, and malformed `review.deep` or `finish` values

### Config reference (summary)

| Key | Default | Notes |
|---|---|---|
| `tracker.type` | `none` | `jira` (needs `project`), `github`, `none` |
| `forge.trunk` / `stacks` / `host` | `main` / `plain` / – | `stacks`: `plain` or `gh-stack`. `host` is for GitHub Enterprise. |
| `gates.lint` / `scopedTests` / `guards` / `fullSuite` | `null` / `null` / `[]` / `null` | `{files}` and `{tests}` get substituted |
| `execution.maxParallel` | `3` | concurrent implementer runs |
| `execution.taskSizeLines` | `[50, 300]` | target diff size per task |
| `execution.fastLaneMaxTasks` | `1` | `0` turns the fast lane off |
| `execution.worktreeRoot` | `.worktrees` | inside the repo, added to `.git/info/exclude` |
| `execution.postWorktree` | `[]` | commands run in each new worktree (`{root}` = primary checkout) |
| `delegation` | self mode | `mode`, `requires`, `lanes`, `fallbackOn` |
| `review.perLayer` | `lanes` | or `debate-review` |
| `review.deep` | `null` | `{ "command": "deep-review", "args": "no-debate" }` |
| `review.fixSeverities` | `["critical","important"]` | lower severities are listed, not fixed |
| `finish.default` | `fold` | `fold`, `consolidate`, `merge-stack` |
| `finish.mergeOnGreen` | `false` | trunk only, never develop/main/stable |
| `brief.*` | `oneShot`, `maxTestRuns: 2`, `noAttribution` | a repo override may only tighten these |
| `safety.*` | all `true` | `noAdminMerge`, `noReviewers`, `attributionSweep` |

Full reference: [`references/config.md`](references/config.md). Ready-made configs:
[`examples/single-provider.json`](examples/single-provider.json) (one provider, `self` mode) and
[`examples/multi-provider.json`](examples/multi-provider.json) (Jira, GitHub Enterprise, `gh stack`, and an
OpenCode → OpenCode Go → Claude implement chain with a Codex debater).

---

## Usage

In your agent, inside the target repo, say any of:

```text
/ludicrous-speed docs/trd-payments.md
/ludicrous-speed ENG-1234
ludicrous speed https://github.com/acme/api/issues/42
go to plaid on this spec: <paste>
```

A ticket key or issue URL is a valid spec. A small ticket goes straight to the fast lane.

Invoking the skill **pre-authorises the whole run**: commits, pushes, PRs, reviews and fixes. Don't use it
if you want to approve every step.

At the end you get one report with:

- ⚠ contract changes (existing tests or scenarios it changed, and why) and blocked tasks
- every PR, bottom-up, with its triage counts and how each check was verified (live run, unit tests, CI or
  code inspection)
- the decisions log (every question the debater settled)
- a suggested review order and the finish result

---

## Safety rules

These hold in every phase and for every lane. They are refusals, not questions:

- No writes to production or live customer data. No outward action beyond the run's own PRs, tickets and comments.
- No admin merge and no bypassing branch protection. Never merges to develop/main/stable. It merges to trunk
  only, and only when `finish.mergeOnGreen` is `true`.
- No reviewer requests (unless `safety.noReviewers` is `false`), and never `--no-verify`.
- An existing test is changed only when the debated decision is that the ticket changes that contract. Every
  such change is flagged ⚠.
- **No AI attribution.** `scripts/sweep-attribution.mjs` runs before every push and must print `clean`.
- Implementer briefs are self-contained and one-shot, name the exact scoped test command, and cap test runs.
- Your repo's `CLAUDE.md` or `AGENTS.md` wins wherever it is stricter.

The scripts make no network calls of their own and never commit. They shell out to `git`, `gh` and the
delegate relays you configured.

---

## Scripts

All under [`scripts/`](scripts/). Node built-ins only.

| Script | Purpose |
|---|---|
| `install.mjs` | Installs the skill and writes its config (guided, manual or skip) |
| `validate-config.mjs` | Merges the user and repo configs, validates them, prints the result |
| `state.mjs` | Run state in `.ludicrous-speed/<run>/run.json`: `init`, `add`, `set`, `decide`, `waves`, `show` |
| `dispatch.mjs` | Sends one brief to one hop of a lane, detached. Exit 3 = `self` lane, exit 4 = chain exhausted. |
| `watch.mjs` | Blocks until `result.json` lands, then prints the next action (`review`, `next-lane`, `redispatch`, `stop`) |
| `sweep-attribution.mjs` | Finds AI attribution in `<base>..HEAD` commit messages. `--fix` rewrites messages only. |
| `lib.mjs` | Shared helpers (arg parsing, config dir, skill dirs, the next-action table) |

Environment overrides:

- `LUDICROUS_SPEED_CONFIG`: the config directory
- `LUDICROUS_SPEED_SKILL_DIRS`: where delegate skills are looked up (path-delimiter separated; default
  `~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`)

---

## Resume and parallel runs

Give each run a short id (`--run ENG-100`, `--run phase-1`). State and artifacts go to
`.ludicrous-speed/<run-id>/`, so parallel runs in one repo never share state.

```bash
node <skill-dir>/scripts/state.mjs show --repo <repo-root> --run <run-id>
```

This shows every task's phase, branch, PR and review status. The run continues from the first task that is
not `reviewed`.

---

## Self-test

```bash
node tests/selftest.mjs
```

This runs offline, with no delegate runs and no network. It covers the config rules, the installer (guided,
manual, repo scope, copy, companion-skill offer), symlinked installs, dispatch resolution, the fallback decisions, waves and cycles, state round-trips,
and the attribution sweep.

---

## Repository layout

```text
SKILL.md                  skill entrypoint (what the agent loads)
references/               per-phase instructions + config reference
adapters/trackers/        jira.md, github.md, none.md
adapters/forges/          gh-stack.md, plain.md
scripts/                  install, config validation, state, dispatch, watch, attribution sweep
examples/                 single-provider.json, multi-provider.json
tests/selftest.mjs        offline self-test
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `required skill X is not installed (needed by lane Y)` | Re-run the installer and accept the companion install, or `npx skills@latest add amElnagdy/delegate-skills -g -s X` (`amElnagdy/review-skills` for `debate-review`), or switch the lane to `{ "via": "self", "model": "..." }` |
| `reviewDebate resolves to the same provider and model as reviewMain` | Give the debater a different model or provider |
| `repo override loosens safety.X` | Remove that key from `.ludicrous-speed.json`. Only the user config can relax it. |
| `npx skills add` fails with an auth or 404 error | The repo is private: run `gh auth login`, then `gh auth setup-git` |
| Jira tracker does nothing | The Atlassian MCP is not connected to your agent. The run falls back to tracker `none`. |
| A delegate run "hangs" | Read its `result.json`. `aborted` = killed from outside, so re-dispatch. `timeout` = the watchdog fired. `failed` = the CLI exited non-zero. |

## License

MIT (declared in `SKILL.md`).
