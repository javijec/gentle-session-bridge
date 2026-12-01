# Gentle Session Bridge

An independent Pi extension for attaching multiple clients to the same running agent session, locally or over SSH. Designed for Pi and Gentle Shell, without Pi RPC mode, Desktop Feed, Herdr Core, or a standalone daemon.

## Status: stage 2 — local discovery

The extension publishes minimal session metadata to a private Linux registry and provides a JSON discovery command. No IPC listener, remote access or conversation replication is enabled yet. Stage 1 was validated by the maintainer on Linux; stage 2 awaits local validation.

## Development

Use Node.js 24 and npm on Linux. All development checks currently run locally; GitHub Actions CI is disabled. Windows and macOS validation is deferred.

```sh
npm install
npm run typecheck
npm test
npm pack --dry-run
```

From a local checkout, run `pi -e ./src/index.ts` or `gentle-shell -e ./src/index.ts`. For package installation, use `pi install ./` or `gentle-shell install ./` from the checkout, then start a fresh session. Run `/gentle-session-bridge` to check that the extension loaded. These are intended smoke-test commands, not a verified host integration.

To list sessions from another terminal, run `npm run --silent sessions`. See [discovery](docs/DISCOVERY.md) for the registry schema and smoke tests.

See [architecture](docs/ARCHITECTURE.md), [protocol](docs/PROTOCOL.md) and [roadmap](docs/ROADMAP.md).
