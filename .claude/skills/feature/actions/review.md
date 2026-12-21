# Review Action

1. Read current-feature.md to understand the goals, the ACs and the ADRs listed in Notes
2. Launch the `reviewer` subagent with: the feature name, its spec path, the AC ids and the ADR ids. It reviews all code changes for this feature (`git diff master...HEAD` plus uncommitted changes), checks each AC against `docs/spec.md` and each ADR, and runs lint / typecheck / tests
3. Combine its findings with these checks:
   - ✅ Goals met
   - ❌ Goals missing or incomplete
   - ⚠️ Code quality issues or bugs (reviewer findings, with `file:line` and BLOCKER / MAJOR / NIT)
   - 🚫 Scope creep (code beyond goals)
   - 🧪 Adequate test coverage for new code (every listed AC has a test named with its id)
4. Final verdict: Ready to complete or needs changes (any BLOCKER / MAJOR or reviewer "CHANGES REQUESTED" = needs changes)

Review is read-only: do not fix anything in this action. The only write allowed: append each BLOCKER / MAJOR finding in AI-written code to `AI log:` in Notes (`what | detected by: reviewer | fix: pending`).
