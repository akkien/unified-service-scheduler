---
name: running-checks
description: How to run lint/typecheck/tests in this environment (nvm Node 24, corepack yarn, Docker CLI path, zsh exit codes)
metadata:
  type: reference
---

- Prefix: `export NVM_DIR=~/.nvm; . ~/.nvm/nvm.sh; nvm use 24`, then `corepack yarn <script>` from `api/`.
- Docker CLI for `test:int` (Testcontainers): add `/Applications/Docker.app/Contents/Resources/bin` to PATH. Full int suite takes about 1–2 min.
- Shell is zsh: `${PIPESTATUS[0]}` is empty; redirect to a file and use `$?` for exit codes. zsh does not word-split `$c`, so a loop over
  `"install --immutable"` fails; run multi-word commands separately.
- `web/` (demo page) has its own Yarn 4 package: `corepack yarn install --immutable|lint|typecheck|test|build` from `web/` (Vitest, fast).
- The implementer may still be editing during a review: re-run a failing check once and re-list `git status -uall` before reporting it.
