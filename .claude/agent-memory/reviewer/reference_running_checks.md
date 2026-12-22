---
name: running-checks
description: How to run lint/typecheck/tests in this environment (nvm Node 24, corepack yarn, Docker CLI path, zsh exit codes)
metadata:
  type: reference
---

- Prefix: `export NVM_DIR=~/.nvm; . ~/.nvm/nvm.sh; nvm use 24`, then `corepack yarn <script>` from `api/`.
- Docker CLI for `test:int` (Testcontainers): add `/Applications/Docker.app/Contents/Resources/bin` to PATH. Full int suite takes about 1–2 min.
- Shell is zsh: `${PIPESTATUS[0]}` is empty; redirect to a file and use `$?` for exit codes.
