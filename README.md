# Gentle Session Bridge

An independent Pi extension for attaching multiple clients to the same running agent session, locally or over SSH. Designed for Pi and Gentle Shell, without Pi RPC mode, Desktop Feed, Herdr Core, or a standalone daemon.

## Status: stage 7 — Rust client

The extension publishes minimal session metadata and opens a private Unix socket per UI-enabled session. Multiple clients can negotiate protocol v1 and ping the same runtime. Stages 1–5 were validated locally on Linux by the maintainer. External prompts and abort use the original host API, with explicit per-runtime opt-in. Stage 6 implements SSH discovery and stdio relay; Windows-to-Linux remote access was reported working; real remote prompts and network interruption checks remain pending.

## Development

Use Node.js 24+ and npm. Development checks run locally; GitHub Actions CI is disabled. Linux and Windows local host operation have been reported working. Windows-to-Linux SSH discovery works; real remote prompts, reverse SSH and reconnection remain pending. macOS is implemented but untested. Windows uses an authenticated Named Pipe; macOS uses a private Unix socket.

```sh
npm run validate -- --install # first run or after dependency changes
npm run validate             # subsequent runs
```

Optional live smoke tests against a running idle TUI: `npm run validate -- --live` or `npm run validate -- --live INSTANCE_ID --prompt` (one real model prompt; explicit opt-in). See [validation](docs/VALIDATION.md).

From a local checkout, run `pi -e ./src/index.ts` or `gentle-shell -e ./src/index.ts`. For package installation, use `pi install ./` or `gentle-shell install ./` from the checkout, then start a fresh session. Run `/gentle-session-bridge` to check that the extension loaded. These are intended smoke-test commands, not a verified host integration.

To list sessions from another terminal, run `npm run --silent sessions`. See [discovery](docs/DISCOVERY.md) for the registry schema and smoke tests.

To test the connection, run `npm run --silent bridge -- ping INSTANCE_ID` or `npm run --silent bridge -- connect INSTANCE_ID`. See [IPC](docs/IPC.md).

Run `npm run --silent bridge -- history INSTANCE_ID` for a snapshot or `npm run --silent bridge -- watch INSTANCE_ID` for a snapshot followed by JSON event lines. See [transcript](docs/TRANSCRIPT.md).

To allow external prompts, type `/gentle-session-bridge enable` in the TUI. Then use `npm run --silent bridge -- chat INSTANCE_ID` or `send INSTANCE_ID "prompt"`. See [control](docs/CONTROL.md).

Remote access: `npm run --silent bridge -- remote HOST /absolute/remote/path/src/cli.ts list`. Use the same prefix for history, watch, send, abort and chat. See [SSH](docs/SSH.md). To validate remote prompts from any client platform, use `npm run validate -- --ssh HOST REMOTE_CLI --live INSTANCE_ID --prompt` with a disposable, opted-in TUI.

The independent Rust client is in `rust-client/`; see [Rust client](docs/RUST_CLIENT.md) for build, smoke tests and integration boundaries.

See [architecture](docs/ARCHITECTURE.md), [protocol](docs/PROTOCOL.md) and [roadmap](docs/ROADMAP.md).

Stage 8G.1 adds a per-account installation locator automatically registered by the extension and a packaged CLI. See [installation discovery](docs/INSTALLATION.md).

### Desktop attachment helper (stage 8E)

Build `cargo build --manifest-path rust-client/Cargo.toml --locked --bin gentle-bridge-discovery`. The helper accepts `attach INSTANCE_ID` or `remote-attach HOST REMOTE_CLI INSTANCE_ID`, in addition to existing list operations. It emits one JSON acknowledgement after hello and ping, keeps the authenticated client alive with pings, and disconnects when stdin closes or receives a byte. It never sends prompts, aborts, or terminates the agent. A failed connection exits unsuccessfully; reconnect is explicit.

### Stage 8F — automated desktop attachment checks

Run `cargo test --manifest-path rust-client/Cargo.toml --locked --test desktop_attachment`
with Node.js 24+ on PATH. The integration tests launch the built discovery
helper against a synthetic protocol-v1 relay. They verify independent
attachments and reattachment, rejected handshake identity, cancellation of a
pending handshake, and heartbeat failure followed by explicit retry. No Pi,
SSH, API credentials, live agent or model prompt is involved. Real local and
SSH smoke tests remain distinct from this automated suite.

### Stage 9D — desktop prompt helper

GPUI uses desktop-send INSTANCE_ID on the machine that owns the running
agent. The command accepts one UTF-8 JSON object on stdin, terminated by
EOF: version (1), id (a valid request identifier), and text (plain text,
up to 16 KiB). It validates the registered running runtime and connects
through the authenticated IPC client. It returns the original control
receipt, augmented with version and instanceId. A valid rejection is
returned with exit code zero; transport/protocol/validation failures
exit nonzero. No prompt content is passed as a command argument, stored
in the environment, or printed in a receipt.

Run /gentle-session-bridge enable in the original TUI to authorize
control for that runtime. The host rejects an unauthorized or busy
request, and deduplicates the same request ID within its receipt window.
A dispatched receipt is not a completed turn. Do not automatically retry
an unconfirmed request; inspect the original transcript. GPUI 9D exposes
send only, not abort. The independent CLI's existing abort remains unchanged.

Tests cover stdin validation, authorization, exact-once host dispatch
for repeated request IDs, conflicting request IDs, busy rejection, and
concurrent watch. Run npm run validate on Node 24+; real local and SSH
host tests remain separate.
