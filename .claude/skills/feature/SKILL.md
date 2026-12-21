---
name: feature
description: Manage current feature workflow - load, start, review, test, explain or complete
argument-hint: load|start|review|test|explain|complete
---

# Feature Workflow

Manages the full lifecycle of a feature from spec to merge.

## Working File

@context/current-feature.md

### File Structure

current-feature.md has these sections:

- `# Current Feature` - H1 heading with feature name when active
- `## Status` - Not Started | In Progress | Complete
- `## Goals` - Bullet points of what success looks like (one per requirement, with AC id)
- `## Notes` - Spec link, ACs, ADR constraints, implementation plan

Completed features are logged in `context/feature-log.md` (newest first) by `complete`.

### Sources

- Feature specs: `context/features/<name>-spec.md` (Overview / Requirements with AC ids / Constraints with ADR ids / Notes)
- Fixes: `context/fixes/<name>.md`
- Order of features: Feature Roadmap in `context/project-overview.md`
- Full acceptance criteria: `docs/spec.md` (source of truth); decisions: `docs/adr/`
- Main branch: `master`

## Task

Execute the requested action: $ARGUMENTS

| Action     | Description                                                          |
| ---------- | -------------------------------------------------------------------- |
| `load`     | Load a feature spec or inline description, write goals + plan        |
| `start`    | Begin implementation, create branch                                  |
| `review`   | Check goals met, ACs/ADRs respected, code quality (reviewer agent)   |
| `test`     | Ensure every listed AC has a test; test domain, services, repos      |
| `explain`  | Document what changed and why                                        |
| `complete` | Commit, merge, push, reset                                           |

See [actions/](actions/) for detailed instructions.

If no action provided, explain the available options.
