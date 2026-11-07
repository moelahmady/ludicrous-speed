# Brief template

Every brief is read by an implementer that knows nothing of this session. Inline everything it needs:
spec text, ACs, file paths, findings. Every path in a brief is **relative to the worktree**: an implementer
is sandboxed to `--cd` and cannot read anything outside it.

## Mode A: task from spec

```
# Task <id>: <title>   (ticket <key>)

## Goal
<one paragraph: the behaviour this task adds, in business terms>

## Acceptance
- <ACn>: <concrete example: given / when / then, with real values>
- Unchanged: <protected behaviour and the tests that guard it>

## Where the code goes
- <file>: <what changes there>
- New code goes in <module/package>. Do not touch files outside this list.

## Structural requirements
<every one you know: layering, size limits, naming, one shared rule for all paths, no test doubles in
production code, error shapes. Put all of them here, now. A second round to add a known requirement is a
brief failure.>

## Rules
1. One-shot. Write the implementation, then the tests, then run the tests once and fix what fails. Do NOT
   write a failing test first and do NOT run tests between edits.
2. Run ONLY: `<exact scoped command>`. Never the full suite. At most <maxTestRuns> test invocations in
   total; if it still fails after the last one, stop and report the output verbatim.
3. Commit message describes only what the change does. NO AI attribution, no Co-Authored-By trailer of
   any kind (not Cursor, not Claude, not Codex), no model names, no session links.
4. Do not commit unless told to; the orchestrator commits after review.

## Report
Files changed and why; the test output verbatim; every deviation from this brief and why.
```

## Mode B: fix (after review or a failed gate)

```
# Fix for task <id>: <one-line problem>

## Root cause
<what is wrong and why, at file:line. Not the symptom. Serialise what you worked out.>

## The fix
<exactly what to change, and where>

## Finding / failure (verbatim)
<the review comment or the gate output>

## Rules
<rules 1–4 from Mode A, with the scoped command for this fix>
```

When the hop is a delegate whose CLI tends to spawn sub-agents (Cursor), append: "Do all the work yourself
in the main thread; do not spawn subagents or switch models."
