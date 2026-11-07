# Epic input mode: an epic that already has stories

Chosen in phase 0 when the input is an epic (key or URL) that has child stories. The stories are the plan;
the skill does not invent its own.

1. **Read** the epic and every child story (tracker adapter). The epic description and each story's
   rules/acceptance are the spec. Skip stories already Done; note them in the plan record.
2. **Size check per story** (decompose.md rules, `execution.taskSizeLines`): a story that fits one PR is one
   task. A story too big for one PR is split into sub-tasks created as **subtasks under that story** (never new
   stories); its sub-tasks become stacked layers whose PRs carry the story key.
3. **Dependencies from the code, not the story order.** Read the code each story touches and set `dependsOn`
   from real data/API dependencies; compute waves as usual (independent stories run in parallel).
4. **No new stories, no new epic.** Branches and PRs use the story key (`<STORY>-<slug>`); one story key per PR.
5. A story whose rules contradict another story or an existing test is a decision for the debater
   (decisions.md), never a stop.
6. Phases 3–8 run as normal. The final summary (consolidate.md section 8) goes on **each story** (its own
   rules) and on **the epic** (all stories, links, deferrals).

Spec-first input (a TRD/page/file) is unchanged: phase 1 decomposes and phase 3 creates the epic and stories.
