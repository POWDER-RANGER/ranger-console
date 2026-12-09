# ADR 0002: Externalized, validated configuration

Status: Accepted, 2026-12-08

## Decision
All paths, ports, endpoints, model ids, VM identifiers, NSI-Fabric locations, timeouts, lease
parameters and resource thresholds live in `config/default.json`. Per-machine overrides go in
`config/local.json` (git-ignored). Structural errors stop startup. Missing dependencies are
reported, and only Edge is fatal for the launcher.

The browser gets model preferences from `GET /api/ui-config`. Its built-in fallback keeps the app
usable if that call fails.

## Rejected
Environment variables for everything (hard to audit). A config JSON Schema in parallel with the
code validation (two sources of truth for Phase 1).
