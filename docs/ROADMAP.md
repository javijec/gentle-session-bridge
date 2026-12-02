# Roadmap

1. Extension packaging, lifecycle and tests — validated locally on Linux by the maintainer.
2. Runtime discovery and stale-record cleanup — validated locally on Linux by the maintainer.
3. Same-user local IPC — validated locally on Linux by the maintainer. Windows and macOS host adapters are now implemented experimentally in stage 6.
4. Authoritative history and streaming — validated locally on Linux by the maintainer.
5. Prompt admission, abort, multiple clients and TUI synchronization — validated locally on Linux by the maintainer.
6. CLI and SSH transport with reconnect — provisionally closed by maintainer decision. Linux and Windows local sessions and Windows-to-Linux discovery reported working; real remote prompts, reverse SSH, interruption and macOS validation deferred.
7. Independent Rust client crate in this repository; GPUI integration begins in stage 8.
8. Session discovery UI and workspaces.
   - 8G.1: stable installation locator and packaged CLI.
   - 8G.2: automatic local discovery in GPUI.
   - 8G.3: automatic SSH alias discovery.
   - 8G.4: password authentication and secure credential storage.
   - 8G.5: import SSH aliases.
   - 8G.6: authorized installation/update.
   - 8G.7: Machine Manager settings.
   - 8G.8: cross-platform validation.
9. Desktop chat integration.
   - 9A: bounded read-only desktop history and live stream.
   - 9B: native external agent tabs and independent lifecycle.
   - 9C: native transcript, scrolling, rich content and streaming.
   - 9D: explicit opt-in prompt submission and receipts.
   - 9E: abort and status synchronization.
   - 9F: multi-client, reconnect and cross-platform validation.
10. Machines and extension installer.
11. Advanced Gentle Shell actions, permission and modal compatibility — initial implementation.
   - 11A: capability discovery, model catalog/selection and effort selection through private IPC.
   - 11B: explicitly confirmed persistent TUI launch in the current project on Unix with tmux; Windows launcher pending.
   - 11C: host command catalog, typed rename and compaction. Generic extension command execution and permission/modal relay pending.
   - 11D: bounded project browser, revision-checked small UTF-8 file editing, Git status/log/diff and per-file stage/unstage. Full editor parity and additional Git actions pending.
12. Hardening, interoperability tests and release.

Gate before GPUI work: real Pi and Gentle Shell TUI sessions must pass multi-client synchronization tests, including prompts from both interfaces, active streaming, disconnect/reconnect, session switch and concurrent input. No second agent may be spawned.

Development validation is local; Linux hosts and portable SSH clients on Linux, Windows and macOS. CI is disabled. Each stage must pass local typechecking, unit tests, package dry-run and applicable real host smoke tests before advancing. Windows local host smoke was reported working; macOS and reverse SSH remain pending.

Use npm run validate for cumulative automated checks; see [validation](VALIDATION.md). Real host UI and approval behavior still require manual checks.


## Stage 11 transport and trust boundary

The additive `desktop-advanced INSTANCE_ID` command accepts one bounded
JSON request on stdin (version 1, type advanced, request ID, action and
optional value). Existing IPC hello, registry and SSH routing still apply.
No arbitrary shell or slash command is forwarded. Capability discovery
reports sanitized model identifiers, current model/effort, host-derived
levels, command names and available context usage. State is queried rather
than guessed; changing the original TUI is observed on a subsequent query.

Mutations share SessionControl's idle/admission reservation and receive
per-runtime deduplicated receipts. No mutation is retried automatically.
The runtime's disable command still revokes new advanced operations.
Project file/Git operations and launch require host project trust. Launch
uses tmux with a fixed Gentle Shell executable and the current project,
never a caller-provided shell command, and returns the tmux session name.
The new TUI must independently load/register the bridge. Windows launch is
not offered. Files are limited to the project, regular text files and
bounded previews; symlinks and Git metadata are rejected. Edits require the
SHA-256 revision from a complete read and check it again before replacing
the file. This is optimistic concurrency, not a filesystem transaction
against adversarial concurrent changes. Git requires the project to be the
repository root; stage/unstage changes only an explicitly selected file.
No arbitrary Git args, checkout, commit, push, permission overrides or
extension modal emulation are implemented. Local host approvals still apply.
Tests cover controller behavior, private IPC state, conflicts and index
operations; actual host execution and full platform validation are pending.
