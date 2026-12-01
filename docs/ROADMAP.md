# Roadmap

1. Extension packaging, lifecycle and tests.
2. Runtime discovery and stale-record cleanup.
3. Authenticated local IPC on Windows, Linux and macOS.
4. Authoritative history and streaming.
5. Prompt admission, abort, multiple clients and TUI synchronization.
6. CLI and SSH transport with reconnect.
7. Rust client crate in Gentle Shell GPUI.
8. Session discovery UI and workspaces.
9. Desktop chat integration.
10. Machines and extension installer.
11. Advanced Gentle Shell actions, permission and modal compatibility.
12. Hardening, interoperability tests and release.

Gate before GPUI work: real Pi and Gentle Shell TUI sessions must pass multi-client synchronization tests, including prompts from both interfaces, active streaming, disconnect/reconnect, session switch and concurrent input. No second agent may be spawned.

Development validation is local on Linux for now; CI is disabled. Stage 1 is not complete until local typechecking, unit tests, package dry-run and real host smoke tests pass. Windows and macOS validation is deferred.
