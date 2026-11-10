# Phases 7–8: finish and clean up

## 7. Finish (no stop; follows config)

`finish.default` picks the path; `fold` is the default.

**Fold** (default: one PR per repo, keeps the reviewed layer PRs):
1. Merge the layer PRs top to bottom into their parent branches (`--merge`, never admin) until the bottom PR
   holds the whole stack. Run `gates.fullSuite` and the guards on it; the bottom PR's CI is the first full CI.
2. Run the deep review (5b) on that consolidated PR and fix Critical/Important.
3. When `finish.mergeOnGreen` is true, wait for every check to pass and merge it into `forge.trunk`
   (`--merge`). Never develop/main/stable. A red check is a finding: fix, push, wait again.
   A repo whose trunk is develop/main/stable (no `playground`, e.g. h6-gateway) gets its PR opened against that
   trunk, made CI-green and deep-reviewed, then left OPEN for the user to merge; the final summary lists it as
   "open, ready to merge". Never debate this; it is a fixed rule.

**Consolidate** (alternative: a new combined branch, layer PRs closed):
1. `git fetch`, then create `<epic-key>-<slug>` from `forge.trunk`.
2. Merge every reviewed stack in, root to tip; resolve conflicts yourself. Then merge the latest
   `forge.trunk` too.
3. Run `gates.fullSuite` on the real machine, plus every guard. Stacked layers usually run no CI, so this is
   the first full run: expect failures that the scoped runs missed (moved patch targets, fixtures, formatting).
   Fix them through the `implement` chain like any finding.
4. Sweep attribution, push, and open the PR to `forge.trunk`. Body: ACs and coverage, the list of layer
   PRs, the decisions log, evidence levels.
5. Run one whole-diff review (phase 5 rules) and fix Critical/Important.
6. Close the layer PRs with a comment linking the consolidated PR.

**Merge the stack** (alternative): the user merges bottom-up. Never admin-merge.

## 8. Cleanup and final summary
- **Final summary comment (always, once the final PRs are merged or open):** post one comment on every
  ticket the run worked (tracker adapter) AND on the spec page when the spec came from Confluence or another
  commentable source. Contents, short and in plain language:
  - the final PR links per repo (merged or open), and what each delivers;
  - what was implemented, rule by rule against the ticket/spec (done, partly done, not done and why);
  - decisions taken with the debater, and any ⚠ contract changes to existing tests;
  - what was deferred or left out, with the reason;
  - the evidence level for each claim (CI, unit tests, Behave, live run, inspection) and what was NOT verified.
  Never claim a live check that did not run.
- Remove only worktrees this run created: `git worktree remove <path>` (no `--force`), after checking
  `git status --porcelain` in each is empty. Keep any with unpushed or uncommitted work and say why.
- Post the PR links (layers and consolidated) on each ticket.
- One closing report: what shipped where, what is still open, what was not verified.
