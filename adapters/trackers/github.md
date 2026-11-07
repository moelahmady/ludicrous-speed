# Tracker: GitHub Issues

Uses `gh`. Set `GH_HOST` when `forge.host` is GitHub Enterprise.

1. Parent: `gh issue create --title "<spec title>" --body "<spec link + task list>"`.
2. Each task: `gh issue create --title "<title>" --body "<ACs, files>\n\nPart of #<parent>"`. Then edit the
   parent body's task list to `- [ ] #<n>` entries.
3. Key = `#<n>`; branch name `<n>-<slug>`; PR body includes `Part of #<n>` (not `Closes`, since a layer PR
   may never merge on its own when the run consolidates).
4. The consolidated PR body carries `Closes #<n>` for every task.
