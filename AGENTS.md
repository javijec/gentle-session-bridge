# Development rules

- Preserve a single authoritative agent runtime; never spawn a duplicate agent to attach.
- Do not depend on Pi RPC mode, Desktop Feed or Herdr Core.
- Use host-provided Pi APIs and type-only host imports where possible; do not bundle Pi.
- Keep wire validation independent of UI; document protocol changes.
- Secure IPC and preserve host approvals; do not expose listeners before access controls exist.
- Run npm run typecheck and npm test for each change; smoke-test the actual hosts before declaring compatibility.
- Keep changes scoped to the current roadmap stage.
