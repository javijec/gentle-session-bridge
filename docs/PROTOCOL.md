# Protocol v1 (design draft)

Stage 3 implements hello/hello_ok negotiation and ping/pong. See [IPC](IPC.md) for exact frames and errors.

Example: `{"type":"hello","version":1}`

Implemented wire framing: UTF-8 newline-delimited JSON, bounded frame size, strict validation, explicit error responses and correlation IDs. Version mismatches must fail closed before disclosure of any session content.

Stage 2 implements local list discovery through the registry (not a wire request). Planned wire operations: attach, detach, snapshot, subscribe, send_prompt, abort. Requests carry unique IDs; mutation retries must be idempotent within a documented window. All state changes come from the runtime.

Planned events: message start/update/end, tool execution start/update/end, agent start/end, session state changes. Each event carries a runtime instance ID and monotonic sequence. Initial snapshot and event cursor must be obtained atomically; reconnect replays retained events or returns a new snapshot when a gap cannot be recovered.

Only hello and ping are implemented on the wire. Discovery is a separate local metadata interface. Future operation names and payloads remain provisional.
