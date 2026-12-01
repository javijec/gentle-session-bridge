import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { PROTOCOL_VERSION } from "./protocol.ts";
import { createSessionLifecycle, type SessionLifecycle } from "./session.ts";

export default function gentleSessionBridge(pi: ExtensionAPI): void {
  let lifecycle: SessionLifecycle | undefined;

  pi.on("session_start", () => {
    lifecycle = createSessionLifecycle();
  });

  pi.on("session_shutdown", () => {
    lifecycle = undefined;
  });

  pi.registerCommand("gentle-session-bridge", {
    description: "Show Gentle Session Bridge foundation status",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) return;
      const status = lifecycle ? "active" : "inactive";
      ctx.ui.notify(
        `Gentle Session Bridge: ${status}; protocol v${PROTOCOL_VERSION}; transport disabled`,
        "info",
      );
    },
  });
}
