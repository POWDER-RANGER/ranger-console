# Kali rescue checklist for Ranger Console

- **Original**: `Kali-zSecurity`. Preserve its virtual disk and snapshots. Do not restore an older snapshot over the current disk to fix a boot failure.
- **Previously booted recovery source**: `Kali-zSecurity-Recovery`. Keep this copy as a separate fallback. Its network adapters are disabled.
- **Standby target**: `Kali-zSecurity-Rescue`, staged from the earlier recovery source. It is not a backup of changes made to the original since the earlier copy.

## Order of operations

1. Verify the current VirtualBox inventory. Only one VM may run at a time. A paused VM still occupies the slot.
2. If Kali stalls before the desktop, inspect the guest console. A running VM is not proof that Linux booted. Try an orderly shutdown; never automatically use End Task, reset, or force power off.
3. Before a filesystem repair, match the root UUID, verify the filesystem is unmounted, and preserve a full independent copy of the disk you intend to repair. Apply repairs to a disposable copy first. Don't attach that disk read-write to a second guest.
4. Boot the rescue copy with its adapters still disabled. Verify an actual desktop or login screen, perform a clean shutdown, then repeat the boot once. Do not report the rescue copy as verified until both runs work.
5. Keep a known-good fallback offline. Treat data recovery from the original as separate from establishing a working standby.

## Observed failure

The original detected its ext4 root as `/dev/sda1`, and the UUID matched the boot parameters. A read-only check on the unmounted filesystem reported that the orphan file (inode 12, block 0) was not clean. Neither the original nor its snapshots were repaired. The original did not respond to the ordinary shutdown request from its recovery prompt. Keep it separate from the standby until a safe handoff is approved.
