# Forge: GitHub with plain stacked branches

Works with plain `gh`.

- Open a layer PR with `--base <parent branch>` (or `forge.trunk` for a root task):
  `gh pr create --base <base> --head <branch> --title "<KEY> <title>" --body-file <file>`. Never `--reviewer`.
- After a parent changes, in the child's worktree: `git fetch` then `git rebase --onto <parent> <old-parent-sha>`.
  Push with `--force-with-lease`. Repeat down the chain.
- When the user merges a parent with squash, retarget the child (`gh pr edit <n> --base <trunk>`) and rebase
  it onto trunk.

GitLab: not implemented.
