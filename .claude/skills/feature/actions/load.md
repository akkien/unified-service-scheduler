# Load Action

1. Check $ARGUMENTS (after "load"):
   - If it looks like a filename (single word, no spaces): Look for `context/features/{name}-spec.md`, `context/features/{name}.md` OR `context/fixes/{name}.md`
   - If it's multiple words: Use as inline feature description, generate goals
   - If empty: Error - "load" requires a spec filename or feature description
   - If current-feature.md Status is "In Progress": stop and warn - finish or complete the active feature first

2. Read the sources:
   - The feature spec, to understand the scope
   - `docs/spec.md`: read in full every AC (and FR / § reference) the spec lists
   - `docs/adr/`: read every ADR listed under Constraints
   - For an inline description: find the matching ACs in `docs/spec.md`; anything not covered by the spec is an open question, not an assumption

3. Update current-feature.md:
   - Update H1 heading to include feature name (e.g., `# Current Feature: Booking Allocation`)
   - Write goals as bullet points under ## Goals - one per requirement, keeping its AC id
   - Write under ## Notes:
     - `Spec:` path to the feature spec
     - `ACs:` the listed AC ids; `ADRs:` each listed ADR with its one-line reminder
     - `Plan:` files to create/modify; tests to write (test names start with the AC id, include the edge cases from `docs/spec.md`); new dependencies with reason; order of implementation
     - `Open questions:` spec gaps (or "none")
     - `AI log:` "none yet" — scratch list filled during start / test / review, copied to `docs/ai-log.md` by `complete`
   - Set Status to "Not Started"

4. Confirm spec loaded and show the feature summary (goals, ACs, ADRs, open questions). The plan is read in current-feature.md before `/feature start`.
