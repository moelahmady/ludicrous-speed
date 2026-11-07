# Forge: GitHub with `gh stack`

Needs the `gh stack` extension (load the `gh-stack` skill if installed for the full reference). Set
`GH_HOST` for Enterprise. Run every command non-interactively.

- One `gh stack` per root task: its chain of stacked children. Parallel root tasks are separate stacks.
- Add a layer: create the task's branch on the parent's branch, commit, then `gh stack submit --auto`.
- After a parent changes: `gh stack sync` (on conflict exit 3: resolve, `git add`, `gh stack rebase --continue`,
  then `gh stack push`).
- `gh stack` refuses to run while a stack branch is checked out in another worktree. For a stack, run its
  layers sequentially in one worktree per stack (checkout the next branch), not one worktree per layer.
  Parallelism comes from separate stacks.
- View: `gh stack view --json`.
- Never pass `--reviewer`. Merging stacks is the user's, in the browser, bottom first.
