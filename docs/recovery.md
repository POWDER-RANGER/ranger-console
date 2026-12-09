# Recovery and rollback

Each item below is taken from the code or the accepted decisions it cites. Nothing here forces
a VM off, deletes data or stops a process the console did not start.

## Rolling back the console

From [ADR 0001](decisions/0001-canonical-repository-and-baseline.md):

- The original app is the first commit of the MSI repository, tagged `baseline-original`.
  `git checkout baseline-original` (or any earlier commit) returns the code to that state.
- An immutable copy of the original folder, `.bak` files included, is kept outside the tree at
  `%USERPROFILE%\Projects\ranger-console-baseline\original`, read-only, with `SHA256SUMS.txt`.
- The original Codex folder was left untouched and can still be run directly.

The public repository starts from the imported snapshot (`f5ca198`) and does not contain the
`baseline-original` tag or the baseline copy; those exist on the MSI only.

## Configuration problems

- Structural errors stop the server and launcher before they start (`server/config.mjs`). Run
  `npm run check-config` to see them.
- To return to defaults, move `config/local.json` aside. If `RANGER_CONFIG` is set, the named
  file must exist; unset it to fall back to `config/local.json`.
- Missing dependencies are warnings. Only a missing Edge stops the launcher.

## Launcher and processes

From `server/managed-launch.mjs` (covered by `test/launcher-ownership.test.mjs`):

- If the port already answers as a **managed** Workbench, the launcher exits and the existing
  window stays in use.
- If it answers as an **unmanaged** Workbench, the launcher refuses with
  `Port <port> is held by an unmanaged Workbench. No process was stopped.` Close that instance
  yourself, or set another `server.port` / `RANGER_PORT`.
- Ollama that was already running is borrowed and never stopped. Ollama the launcher started is
  stopped when the window lease ends.
- If Ollama fails to start, the dashboard stays open without models.

## Kali VM: clean shutdown and retry

From `server/kali-recovery.mjs` and `server/kali-status.mjs` (covered by
`test/kali-clean-recovery.test.mjs`, `test/kali-start-queue.test.mjs`):

- A clean shutdown sends one ACPI power-button request, then polls `vm.shutdownPolls` times every
  `vm.shutdownPollMs` (default 20 × 2 s).
- Recovery phases, as shown in `vm.status.read`: `waiting`, `ready` (powered off cleanly),
  `stopped_uncleanly` (`aborted` or `saved`), `timed_out`, `failed`, `retry_used`.
- After `ready`, `timed_out`, `failed` or `stopped_uncleanly`, a start is blocked with
  `clean_shutdown_not_confirmed` until the VM reports `poweroff`. A manual start is then
  allowed, and the phase becomes `retry_used`.
- The console never resets, force-powers-off or restores snapshots.

For a guest that does not boot, follow the [Kali rescue checklist](Kali-Rescue-Checklist.md).

## After an incident

Record what happened as `failure` evidence in the affected capability contract. The registry
lets a capability drop back to `Implemented` only with that evidence (see
[capabilities.md](capabilities.md#lifecycle)).
