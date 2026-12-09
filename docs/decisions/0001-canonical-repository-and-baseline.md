# ADR 0001: Canonical repository and immutable baseline

Status: Accepted, 2026-12-08 (Phase 1 authorization §1)

## Context
The working app lived in a Codex output folder with about 50 `.bak` files and no version control.

## Decision
- Canonical project: `%USERPROFILE%\Projects\ranger-console`, git, branch `main`.
- First commit is the original app unchanged, tagged `baseline-original`.
- Immutable reference copy of the original folder, every `.bak` included:
  `%USERPROFILE%\Projects\ranger-console-baseline\original`. Files are marked read-only, with
  `SHA256SUMS.txt` and `SOURCE.txt` beside it.
- The original Codex folder is left untouched.
- `.bak` files are never committed. Their history value is assessed later, from the baseline copy.

## Consequences
Rollback is a git checkout or a switch back to the untouched original. See docs/recovery.md.
