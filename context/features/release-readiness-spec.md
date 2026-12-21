# Release Readiness

## Overview

Prepare the first release for handover: GenAI design section, AI collaboration narrative, a final full-codebase review and a stakeholder demo walkthrough.

## Requirements

- Fill system-design §6 "How GenAI assisted the design phase" from `docs/ai-log.md` (system-design §6)
- Write README "AI Collaboration Narrative": strategy for guiding the AI, verification and refinement, quality assurance (README)
- Full-codebase `reviewer` pass; fix findings or record them as accepted risks (spec §7)
- Stakeholder demo outline (5–10 min): team/context intro, design and implementation highlights, AI collaboration story (1–2 min), live demo, lessons learned and challenges; dry-run the demo (spec §8)
- Clean clone → `docker compose up` → tests pass (spec §8)

## Constraints

- No ADR changes; if a decision changed during the project, it must already have a superseding ADR

## Notes

- Demo outline location is decided by the engineering lead (not committed if private)
