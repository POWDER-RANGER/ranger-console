# ADR 0003: One authentication and authorization module

Status: Accepted, 2026-12-08

## Context
`server.mjs` repeated the lease/origin check in four handlers, with small differences.

## Decision
`server/auth.mjs` separates three concerns:
1. **Authentication**: loopback Host plus same-origin check, then the principal is `window`
   (valid lease, compared in constant time, launcher IPC connected) or `local`.
2. **Authorization**: a fixed scope table. Unknown scopes are denied.
3. **Request validation**: body shape, JSON content type, window-id format.

Capability execution rules (lifecycle, enablement) stay in the registry. Every dynamic route
in `server.mjs` is one table entry naming its method, scope and body rule.

## Behavior changes
A wrong HTTP method on `/__lifecycle/*` and `/health` now returns 405 instead of 403/404.
Nothing else changed.
