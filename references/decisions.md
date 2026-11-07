# Decisions (never a user stop)

Use for every judgment call in any phase, including plan assumptions and contract conflicts with existing tests: an ambiguous AC, an implementer deviation that changes
behaviour, two valid designs, a fix that did not converge in two rounds, an existing test that seems to
contradict the change.

1. **Frame.** Options (2–4), what each one touches, and your pick: the logical minimal option that still
   satisfies the spec. Minimal means fewest files and least behaviour change, not least effort.
2. **Debate.** Dispatch the `decide` lane read-only with the frame, the relevant spec text and the diff:
   `dispatch.mjs --lane decide --read-only ...`. Ask it to attack the pick and name a better option if one
   exists. One round; a second round only if it disagreed.
3. **Decide.** Take the option both accept. Still split after round two: take the option that changes less
   behaviour and touches fewer files, and continue.
4. **Log.** `state.mjs decide --id <task> --question ... --pick ... --objection "<debater's strongest point>"`,
   and add it to the layer PR's Decisions section.

## Limits that need no question
- A failing existing test or scenario is a regression by default: fix the code. Only when the debated
  decision is that the ticket itself amends that contract, change it, log it with `--contract-change`, and
  list it ⚠ in the PR body and the final report.
- Never write to production or live customer data; never take an outward action beyond the run's PRs,
  tickets and comments. If something can only be verified that way, skip it and report it unverified.
- Never admin-merge; merges follow `finish.mergeOnGreen`, trunk only.

None of these is a reason to stop and ask: each has a default action above. The run continues.
