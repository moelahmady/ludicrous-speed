# Tracker: Jira

Orchestrator instructions, not a script: Jira access goes through the orchestrator's Atlassian MCP tools
(on Claude Code: `mcp__atlassian__*`). If that MCP is not connected, say so and switch to tracker `none`
for this run. Never fall back to scraping or a web search.

1. Parent: use `tracker.epicKey` if set; otherwise create an Epic in `tracker.project` with the spec title and
   a link to the spec.
2. One child per task (type Story or Task), summary `<title>`, description = the task's ACs and files,
   linked to the parent.
3. Assign every epic and child you create to the user running the skill. Get their account id once per
   run (`atlassianUserInfo`, or `lookupJiraAccountId` with their email) and pass it as `assignee_account_id`
   on create. If a create ignores it, set it with `editJiraIssue` `{"assignee": {"accountId": ...}}`. When
   the run uses an existing `tracker.epicKey`, assign that epic too if it has no assignee yet.
4. If `tracker.initialStatus` is set (e.g. "To Do"), right after each create: get transitions, find that
   status by name, apply it.
5. Record keys with `state.mjs set --id <task> --ticket <KEY>`.
6. In phase 8, comment the PR links on each ticket. Do not transition tickets to Done: the work is not
   merged yet. Check for required fields that block closing before you ever try.
