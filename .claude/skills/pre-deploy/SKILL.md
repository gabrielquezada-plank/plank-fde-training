---
name: pre-deploy
description: Run the pre-deploy checks (types, tests, stray console.log, environment variables) and report a pass or fail table with a verdict.
disable-model-invocation: true
allowed-tools: Bash(pnpm typecheck:*), Bash(pnpm test:*), Bash(grep:*), Bash(node -e:*), Bash(echo:*)
---

# Pre-deploy

Claude Code ran these commands before you read this. Each output ends with the
command's exit code.

## Types

!`pnpm typecheck 2>&1; echo "[exit $?]"`

## Tests

!`pnpm test 2>&1; echo "[exit $?]"`

## console.log under src/

!`grep -rn "console\.log" src; echo "[exit $?]"`

## Environment variables

!`node -e 'try { process.loadEnvFile(".env.local") } catch {} const names = require("fs").readFileSync(".env.example", "utf8").split("\n").map((l) => l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1]).filter(Boolean); const missing = names.filter((n) => !process.env[n]); console.log(missing.length ? "missing: " + missing.join(", ") : "all set: " + names.join(", "))' 2>&1; echo "[exit $?]"`

## Your answer

Reply with a table of the four checks (columns: check, result, detail) and then
one line, `Verdict: ready to deploy` or `Verdict: not ready`. Write nothing else.

- **Types** and **Tests** pass on `[exit 0]`; on any other exit code, quote the
  first error in detail.
- **console.log** passes when grep found nothing (`[exit 1]` with no matches);
  otherwise list each `file:line`.
- **Environment variables** passes on `all set`; on `missing`, list the names.

The verdict is ready only if all four pass.
