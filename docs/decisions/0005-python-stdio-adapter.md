# ADR 0005: Python interoperability over a versioned stdio protocol

Status: Accepted, 2026-12-08

## Decision
Protocol `ranger.stdio/1` (docs/stdio-protocol.md). One process per call, explicit interpreter,
argument array, `-I` isolation, one-line JSON request and response, bounded output, timeout and
cancellation that kill the process tree, and structured error codes. The runner uses only the
standard library.

The NSI-Fabric host-health read now uses it. It replaces a `python -c "..."` call, so no Python
source is assembled in a string any more.

## Notes
Per-call processes cost around 100-300 ms, which is fine for the 4-second cached health read. A
persistent worker is a Phase 2 option if a capability needs lower latency.
