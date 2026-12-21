# Start Action

1. Read current-feature.md - verify Goals are populated
2. If empty, error: "Run /feature load first"
3. Set Status to "In Progress"
4. Create and checkout the feature branch from `master` (derive name from H1 heading: `feature/<kebab-name>`, or `fix/<kebab-name>` for a fix)
5. Re-read the full ACs in `docs/spec.md` and the ADRs listed in Notes (the session may be new)
6. List the goals, then implement them one by one following the Plan in Notes:
   - Write the tests first (names start with the AC id), see them fail for the right reason, then write the code
   - Never weaken, skip or delete a test to make it pass
   - New dependency or a gap in the spec: stop and ask
   - Log as you go: append one line to `AI log:` in Notes the moment the AI's code or plan is wrong (caught by a test, lint, typecheck or the engineer), a proposal is rejected or changed, or a debugging session finds a root cause — `what | detected by | fix`
7. Run `yarn lint`, `yarn typecheck`, `yarn test` and `yarn test:int`; fix failures
8. Report goals done and suggest `/feature test` then `/feature review`
