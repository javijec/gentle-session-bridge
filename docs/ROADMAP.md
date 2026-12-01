# Roadmap

1. Extension packaging, lifecycle and tests — validated locally on Linux by the maintainer.
2. Runtime discovery and stale-record cleanup — validated locally on Linux by the maintainer.
3. Same-user local IPC — validated locally on Linux by the maintainer. Windows and macOS deferred.
4. Authoritative history and streaming — validated locally on Linux by the maintainer.
5. Prompt admission, abort, multiple clients and TUI synchronization — validated locally on Linux by the maintainer.
6. CLI and SSH transport with reconnect — implemented; Windows-to-Linux remote connection/discovery reported working. Real prompt, updated portable suite and connection interruption checks pending; macOS client prepared but untested.
7. Rust client crate in Gentle Shell GPUI.
8. Session discovery UI and workspaces.
9. Desktop chat integration.
10. Machines and extension installer.
11. Advanced Gentle Shell actions, permission and modal compatibility.
12. Hardening, interoperability tests and release.

Gate before GPUI work: real Pi and Gentle Shell TUI sessions must pass multi-client synchronization tests, including prompts from both interfaces, active streaming, disconnect/reconnect, session switch and concurrent input. No second agent may be spawned.

Development validation is local; Linux hosts and portable SSH clients on Linux, Windows and macOS. CI is disabled. Each stage must pass local typechecking, unit tests, package dry-run and applicable real host smoke tests before advancing. Local extension hosting on Windows and macOS is deferred; macOS client validation is pending.

Use npm run validate for cumulative automated checks; see [validation](VALIDATION.md). Real host UI and approval behavior still require manual checks.
