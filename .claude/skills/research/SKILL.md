---
name: research
description: Run a research task to generate documentation
argument-hint: <prompt-name>
---

## Task

Execute research task: $ARGUMENTS

---

### Instructions

1. If no argument provided, error: "Usage: /research <prompt-name>"
2. Look for prompt file at `context/research/{$ARGUMENTS}.md`
3. If not found, error: "Prompt file not found at context/research/{$ARGUMENTS}.md"
4. Read the prompt file which should contain:
   - **Output**: Where to write results (e.g., `context/research/prisma-exclusion-errors-findings.md`)
   - **Research**: What to investigate
   - **Include**: Specific details to capture
   - **Sources**: What files/tools to use
5. Execute the research using appropriate tools:
   - Read files (`docs/spec.md`, `docs/adr/`, Prisma schema and migrations, code)
   - Search the codebase for patterns
   - Search the web / official docs for library behaviour (NestJS, Prisma, PostgreSQL, OpenTelemetry)
6. Write findings to the specified output location
7. Summarize what was discovered. If a finding contradicts an ADR, flag it - do not change the ADR
