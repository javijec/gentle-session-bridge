import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { PROTOCOL_VERSION } from "./protocol.ts";
import { createSessionLifecycle, type SessionLifecycle } from "./session.ts";
import { SessionRegistry, type SessionStatus } from "./registry.ts";

export default function gentleSessionBridge(pi: ExtensionAPI): void {
  registerBridge(pi);
}

/** Injectable registry factory keeps host tests isolated from the real user registry. */
export function registerBridge(pi: ExtensionAPI, makeRegistry = () => new SessionRegistry()): void {
  let lifecycle: SessionLifecycle | undefined;
  let registry: SessionRegistry | undefined;
  let status: SessionStatus = "idle";
  let published = false;
  let failure: string | undefined;

  function report(error: unknown, ctx: ExtensionContext): void {
    const message = error instanceof Error ? error.message : String(error);
    if (failure !== message && ctx.hasUI) ctx.ui.notify(`Gentle Session Bridge: ${message}`, "warning");
    failure = message;
  }

  function publish(ctx: ExtensionContext, model = ctx.model): void {
    if (!lifecycle || !registry) return;
    try {
      registry.publish(lifecycle, {
        sessionId: ctx.sessionManager.getSessionId(),
        cwd: ctx.cwd,
        model: model ? `${model.provider}/${model.id}` : null,
        status,
      });
      published = true;
      failure = undefined;
    } catch (error) {
      published = false;
      report(error, ctx);
    }
  }

  function stop(ctx: ExtensionContext): void {
    try { if (lifecycle && registry) registry.remove(lifecycle.instanceId); }
    catch (error) { report(error, ctx); }
    finally { lifecycle = undefined; registry = undefined; published = false; }
  }

  pi.on("session_start", (_event, ctx) => {
    stop(ctx);
    if (!ctx.hasUI) return;
    try {
      registry = makeRegistry();
      registry.list(); // Reap records left by crashed instances.
      lifecycle = createSessionLifecycle();
      status = "idle";
      publish(ctx);
    } catch (error) { report(error, ctx); }
  });

  pi.on("session_shutdown", (_event, ctx) => stop(ctx));
  pi.on("agent_start", (_event, ctx) => { status = "working"; publish(ctx); });
  pi.on("agent_end", (_event, ctx) => { status = "idle"; publish(ctx); });
  pi.on("model_select", (event, ctx) => publish(ctx, event.model));

  pi.registerCommand("gentle-session-bridge", {
    description: "Show Gentle Session Bridge discovery status",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) return;
      const state = published ? "active; discovery enabled" : "inactive; discovery unavailable";
      ctx.ui.notify(
        `Gentle Session Bridge: ${state}; protocol v${PROTOCOL_VERSION}; transport disabled`,
        "info",
      );
    },
  });
}
