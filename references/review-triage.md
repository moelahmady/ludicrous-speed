# Phases 5–6: review each layer, then the queue

## 5. Per-layer review
Review the layer's own diff (parent branch to head), with the task's ACs as the spec.
- `review.perLayer: "debate-review"`: run that skill with `--dry-run` on the layer PR, passing the ACs as `--spec`.
- `review.perLayer: "lanes"`: `reviewMain` reviews (read-only), then `reviewDebate` attacks the findings
  and adds its own, then you decide each one.

Triage every finding: Critical / Important / Minor / Rejected, each with evidence. Verify a finding against
the code before acting on it: reviewers are confident when wrong too.
- Severities in `review.fixSeverities`: fix through a mode-B brief to the `implement` chain, then re-verify
  (execute.md step 5), commit, sweep, push. Re-review only the fix diff.
- Others: listed in the triage table, not fixed.
- Rejected: one line of evidence each.

Then `state.mjs set --phase reviewed`. Restack children if the layer changed.

## 5b. Deep review before peer review (full pipeline only)
Runs when `review.deep` is set, once every layer of a stack is `reviewed`, and before the review queue.
Never on the fast lane.

1. Bottom-up, one layer PR at a time, invoke the configured command or skill with the PR:
   `review.deep.command` plus `review.deep.args`, e.g. `/deep-review <pr-url> no-debate`. It runs with its
   own delegation and fix rules; let it apply fixes (that is its default) unless `args` says otherwise.
   Phase 5 already ran a debate review on this head, so pass the deep reviewer's switch for skipping its own
   debate lane (for `deep-review`: `no-debate`, which reuses that run's artifacts) rather than paying twice.
   Run it on the head that phase 5 reviewed; if the head moved since, the debate artifacts no longer match
   and the deep reviewer runs without them.
2. After each layer: read what it changed (`git log`/diff since your last reviewed head), re-run the gates
   yourself, run the attribution sweep, push, then restack the layers above it (forge adapter).
3. Findings it left unfixed: triage them like phase 5 (fix Critical/Important through the `implement` chain).
4. Record `state.mjs set --note "deep-review: <verdict>, <n> fixed"` per layer. The review queue shows the
   deep-review verdict next to the debate-review counts.

A deep review that reports a contract conflict or a weakened test is handled by decisions.md, not by the
user, with the same limits.

## 6. Review report (no stop)
Write it to the run log and the final report; do not wait for a reply. It lists:
1. ⚠ contract changes and `blocked` tasks first, if any.
2. The stacks, bottom-up, one row per PR: task, ticket, PR link, lines, triage counts, evidence level of
   each check (live run / unit tests / CI / code inspection; do not upgrade one into another).
3. The decisions log.
4. Suggested review order.
5. The finish options (phase 7).

Before listing a PR, check its live state with the forge CLI. Only list PRs that are still open.

If the user later comments on a PR, treat it as a finding: triage, fix, re-verify, push.
