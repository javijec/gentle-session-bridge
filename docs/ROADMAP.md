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
11. Advanced Gentle Shell actions, permission and modal compatibility.
12. Hardening, interoperability tests and release.

Gate before GPUI work: real Pi and Gentle Shell TUI sessions must pass multi-client synchronization tests, including prompts from both interfaces, active streaming, disconnect/reconnect, session switch and concurrent input. No second agent may be spawned.

Development validation is local; Linux hosts and portable SSH clients on Linux, Windows and macOS. CI is disabled. Each stage must pass local typechecking, unit tests, package dry-run and applicable real host smoke tests before advancing. Windows local host smoke was reported working; macOS and reverse SSH remain pending.

Use npm run validate for cumulative automated checks; see [validation](VALIDATION.md). Real host UI and approval behavior still require manual checks.
