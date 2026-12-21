# Complete Action

0. Before committing:
   - Run `yarn lint`, `yarn typecheck`, `yarn test`, `yarn test:int`, `yarn build`. If anything fails, stop - do not commit
   - Check docs still agree with the code (`docs/spec.md`, `docs/system-design.md`, `README.md`, `docs/api/examples.http`, Commands in `CLAUDE.md`); fix or report gaps
   - Prepend a dated entry for this feature to `docs/ai-log.md` (template at the top of that file), before Notes are cleared: copy the `AI log:` lines from Notes (update any `fix: pending`), add the pivotal prompts and the verification performed. Skip only if `AI log:` is empty and no prompt shaped the outcome
1. Stage all changes and commit with a descriptive conventional message (no Claude attribution)
2. Switch to `master` and merge the feature branch (no push yet)
3. Delete the local feature branch
4. Reset current-feature.md:
   - Change H1 back to `# Current Feature`
   - Set Status to "Not Started"
   - Clear Goals and Notes sections (keep placeholder comments)
5. Prepend the feature summary to `context/feature-log.md`, directly below its intro (newest first), in the format shown there: feature name, date, what was built, ACs covered, test count
6. Commit the reset and the log: `chore: reset current-feature.md after completing [feature]`
7. Push `master` to origin ONCE (single push with all changes). If no `origin` remote exists, skip and say so
8. If feature branch was previously pushed, delete it from origin
