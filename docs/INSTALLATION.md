# Installation discovery (stage 8G.1)

The extension and the CLI share protocol v1. Starting a UI-enabled session
with the extension automatically publishes a private installation locator
after successful session registration. The locator persists after all
sessions stop; it describes the last successfully registered installation,
not a running agent. A locator failure is reported without stopping IPC
or removing the session.

## Stable per-account locator

- Linux/macOS: `~/.local/state/gentle-session-bridge/installation.json`, using
  the OS account home (independent of XDG_STATE_HOME).
- Windows: the existing registered profile's
  `AppData/Local/gentle-session-bridge/installation.json`. The explicitly
  configured GENTLE_BRIDGE_WINDOWS_STATE_ROOT override remains supported.

Schema 1 contains `schemaVersion`, `protocolVersion`, `packageVersion`,
`platform`, `arch`, absolute `node`, absolute `cli`, and absolute
`registry` paths. The registry path is the actual directory chosen by the
extension, including an XDG override. It is metadata, not authorization
to execute or read arbitrary files. Clients must validate the manifest and
probe the CLI before use. The manifest contains no SSH credentials, prompts,
history or per-project directories. The latest registration wins if
multiple checkouts are used by one account. Reading an absent locator
returns null and creates no directories.

The locator is atomically replaced, limited to 16 KiB, and protected using
the existing account-private directory and permission checks. Symlinks,
incompatible versions, foreign ownership and unsafe permissions fail closed.

## CLI

For a development checkout:
```sh
npm install
npm run build
node src/bin.mjs version
node src/bin.mjs locate
node src/bin.mjs list
```

Launch the extension once and run locate from another terminal to see the
automatically registered installation. Use `node src/bin.mjs register` to
register this installation explicitly even before launching an agent.
The existing TypeScript development CLI remains available.

The package exposes an npm bin named `gentle-session-bridge`. npm package
builds ship emitted JavaScript in dist/ (Node does not strip TypeScript
from dependencies). For an optional global command from a development
checkout, use `npm link` after building, or `npm pack` and install the
resulting tarball with npm. The package remains private; this is not
a public npm release.

```sh
gentle-session-bridge version
gentle-session-bridge locate
gentle-session-bridge list
gentle-session-bridge relay INSTANCE_ID
```

The existing explicit CLI and Rust helper interface remains compatible.
Stage 8G.2 will add GPUI local discovery from the locator. Stage 8G.3
will probe it remotely over SSH and handle noninteractive environments;
no SSH credentials, installation automation or GPUI changes are included
in 8G.1. A custom registry path is advertised here; automatically using it
when the caller's environment differs is a later integration task.
