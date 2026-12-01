# Gentle Session Bridge

An independent Pi extension for attaching multiple clients to the same running agent session, locally or over SSH. Designed for Pi and Gentle Shell, without Pi RPC mode, Desktop Feed, Herdr Core, or a standalone daemon.

## Status: stage 1 — foundation

The extension currently registers a diagnostic command and tracks its lifecycle in memory. No listener, discovery registry, remote access or conversation replication is enabled yet. Installation and runtime compatibility must be verified against real hosts.

## Development

Use Node.js 24 and npm on Linux. All development checks currently run locally; GitHub Actions CI is disabled. Windows and macOS validation is deferred.

```sh
npm install
npm run typecheck
npm test
npm pack --dry-run
```

From a local checkout, run `pi -e ./src/index.ts` or `gentle-shell -e ./src/index.ts`. For package installation, use `pi install ./` or `gentle-shell install ./` from the checkout, then start a fresh session. Run `/gentle-session-bridge` to check that the extension loaded. These are intended smoke-test commands, not a verified host integration.

See [architecture](docs/ARCHITECTURE.md), [protocol](docs/PROTOCOL.md) and [roadmap](docs/ROADMAP.md).
