# Test Action

1. Read current-feature.md to understand what was implemented and which ACs it covers
2. Run `git diff master --name-only` and identify domain functions, services, repositories and controllers added/modified for this feature
3. AC coverage: for every AC id in Goals, search test names (`grep -rn "AC-xx" api/src api/test --include="*spec.ts"`). Each AC must have at least one test whose name contains its id. Write the missing ones
4. For functions without tests that have testable logic, write tests:
   - Jest; strategy per ADR-0006
   - Pure domain logic → unit test co-located as `*.spec.ts` with a fixed `Clock`
   - Anything depending on constraints, transactions or HTTP behaviour → integration / e2e test in `api/test/` against Testcontainers PostgreSQL
   - Test happy path, error cases and the edge cases listed in `docs/spec.md`
   - Do not write tests just to write them. Use your best judgement
   - Never weaken, skip or delete an existing test
5. Run `yarn test` and `yarn test:int` to verify all tests pass. If a new test exposes a bug in AI-written code, append it to `AI log:` in Notes (`what | detected by | fix`)
6. Report:
   - AC → test name(s) table
   - Test coverage for the new feature code (`yarn test --coverage`)
