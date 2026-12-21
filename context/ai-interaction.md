# AI Interaction Guidelines

## Communication

- Be concise and direct
- Explain non-obvious decisions briefly
- Ask before large refactors or architectural changes
- Don't add features not in the project spec (`docs/spec.md`). If behaviour is unspecified, ask; then record the answer in the spec
- Never delete files without clarification
- Adding a dependency: state why and what alternative was considered, before installing
- Do not reverse or contradict an ADR without asking. A changed decision = a new ADR that supersedes the old one
- Keep each fact in one place; cross-reference by AC id / ADR number instead of copying text
- Log AI evidence as it happens: inside a feature, in `AI log:` of @context/current-feature.md; outside a feature (design discussions, scope decisions, workflow changes), directly in `docs/ai-log.md`

## Workflow

This is the common workflow that we will use for every single feature/fix:

1. **Document** - `/feature load <name>` documents the feature (goals + implementation plan) in @context/current-feature.md. I read the plan there before starting.
2. **Branch** - `/feature start` creates a new branch for the feature/fix from `master`
3. **Implement** - Implement the goals in @context/current-feature.md one by one. Write tests together with or before the code
4. **Test** - `/feature test`: every AC the feature lists has a test whose name contains the AC id. Run `yarn lint`, `yarn typecheck`, `yarn test`, `yarn test:int`, `yarn build` and fix any errors
5. **Iterate** - Iterate and change things if needed
6. **Review** - `/feature review` runs the read-only `reviewer` subagent against the feature's ACs and ADRs
7. **Commit** - Only after build, lint and tests pass (`/feature complete`)
8. **Merge** - Merge to `master` (`/feature complete`)
9. **Delete Branch** - Delete branch after merge (`/feature complete`)
10. Reset @context/current-feature.md and prepend the feature summary to `context/feature-log.md` (`/feature complete`)

Do NOT commit without permission and until the build passes. If build fails, fix the issues first.
Running `/feature complete` is the permission to commit, merge and push for that feature.

At the start of a session, check @context/current-feature.md. If no feature is active, load the next one from the Feature Roadmap in @context/project-overview.md.

## Branching

We will create a new branch for every feature/fix. Name branch **feature/[feature]** or **fix/[fix]**, etc. The main branch is `master`. Ask to delete the branch once merged.

## Commits

- Ask before committing (don't auto-commit)
- Use conventional commit messages (feat:, fix:, chore:, etc.)
- Keep commits focused (one feature/fix per commit)
- Never put "Generated With Claude" or a Claude `Co-Authored-By` line in the commit messages

## When Stuck

- If something isn't working after 2-3 attempts, stop and explain the issue
- Don't keep trying random fixes
- Ask for clarification if requirements are unclear

## Code Changes

- Make minimal changes to accomplish the task
- Don't refactor unrelated code unless asked
- Don't add "nice to have" features
- Preserve existing patterns in the codebase
- Never weaken, skip or delete a test to make it pass. If a test looks wrong, stop and ask
- No secrets in code or docs. Do not read `.env`

## Code Review

Review AI-generated code periodically and before every `/feature complete`, especially for:

- Correctness against the listed ACs (status codes, error codes, edge cases)
- Time logic (half-open intervals, time zones, DST) and double-booking under concurrency
- Security (input validation, parameterised SQL)
- Performance (N+1 queries, missing indexes)
- Patterns (matches existing codebase and ADRs?)

## Definition of Done

- All Goals in @context/current-feature.md met
- `yarn lint`, `yarn typecheck`, `yarn test`, `yarn test:int` pass
- Every AC the feature lists has at least one test whose name contains the AC id
- Docs updated if behaviour / commands / architecture changed (spec, system-design, README, examples.http, CLAUDE.md commands)
- `docs/ai-log.md` has an entry for the feature (from `AI log:` in Notes) if the AI made a mistake, a proposal was rejected or a debugging session found a root cause
