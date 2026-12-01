import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { PROTOCOL_VERSION } from "./protocol.ts";
import { createSessionLifecycle, type SessionLifecycle } from "./session.ts";
import { SessionRegistry, type SessionStatus } from "./registry.ts";
import { IpcServer } from "./ipc-server.ts";
import { Transcript } from "./transcript.ts";

export default function gentleSessionBridge(pi: ExtensionAPI): void { registerBridge(pi); }

export function registerBridge(pi: ExtensionAPI, makeRegistry = () => new SessionRegistry()): void {
  let lifecycle: SessionLifecycle | undefined;
  let registry: SessionRegistry | undefined;
  let server: IpcServer | undefined;
  let status: SessionStatus = "idle";
  let published = false;
  let failure: string | undefined;

  function report(error: unknown, ctx: ExtensionContext): void {
    const message = error instanceof Error ? error.message : String(error);
    if (failure !== message && ctx.hasUI) ctx.ui.notify(`Gentle Session Bridge: ${message}`, "warning");
    failure = message;
  }

  function publish(ctx: ExtensionContext, model = ctx.model): void {
    if (!lifecycle || !registry || !server) return;
    try {
      registry.publish(lifecycle, {
        sessionId: ctx.sessionManager.getSessionId(),
        cwd: ctx.cwd,
        model: model ? `${model.provider}/${model.id}` : null,
        status,
        transport: "unix",
      });
      published = true;
      failure = undefined;
    } catch (error) { published = false; report(error, ctx); }
  }

  async function stop(ctx: ExtensionContext): Promise<void> {
    const oldServer = server;
    const oldRegistry = registry;
    const oldLife = lifecycle;
    server = undefined;
    lifecycle = undefined;
    registry = undefined;
    published = false;
    try { if (oldServer) await oldServer.close(); }
    catch (error) { report(error, ctx); }
    try { if (oldLife && oldRegistry) oldRegistry.remove(oldLife.instanceId); }
    catch (error) { report(error, ctx); }
  }

  // Pi awaits lifecycle handlers. Serialize start/shutdown defensively as well.
  let transition = Promise.resolve();
  function lifecycleTask(task: () => Promise<void>): Promise<void> {
    transition = transition.then(task, task);
    return transition;
  }

  pi.on("session_start", (_event, ctx) => lifecycleTask(async () => {
    await stop(ctx);
    if (!ctx.hasUI) return;
    try {
      registry = makeRegistry();
      registry.list();
      lifecycle = createSessionLifecycle();
      status = "idle";
      const transcript = new Transcript(lifecycle.instanceId, ctx.sessionManager.getBranch());
      server = await IpcServer.start(lifecycle.instanceId, (error) => report(error, ctx), transcript);
      publish(ctx);
      if (!published) await stop(ctx);
    } catch (error) { report(error, ctx); await stop(ctx); }
  }));
  pi.on("session_shutdown", (_event, ctx) => lifecycleTask(() => stop(ctx)));
  pi.on("agent_start", (_event, ctx) => { status = "working"; publish(ctx); server?.transcript.agent(true); });
  pi.on("agent_end", (_event, ctx) => {
    status = "idle"; publish(ctx);
    server?.transcript.reconcile(ctx.sessionManager.getBranch());
    server?.transcript.agent(false);
  });
  pi.on("message_start", (event) => { server?.transcript.message("start", event.message); });
  pi.on("message_update", (event) => { server?.transcript.message("update", event.message); });
  pi.on("message_end", (event) => { server?.transcript.message("end", event.message); });
  pi.on("tool_execution_start", (event) => { server?.transcript.tool("start", event); });
  pi.on("tool_execution_update", (event) => { server?.transcript.tool("update", event); });
  pi.on("tool_execution_end", (event) => { server?.transcript.tool("end", event); });
  pi.on("session_tree", (_event, ctx) => { server?.transcript.reconcile(ctx.sessionManager.getBranch()); });
  pi.on("session_compact", (_event, ctx) => { server?.transcript.reconcile(ctx.sessionManager.getBranch(), true, true); });
  pi.on("model_select", (event, ctx) => publish(ctx, event.model));

  pi.registerCommand("gentle-session-bridge", {
    description: "Show Gentle Session Bridge discovery and IPC status",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) return;
      const state = published && server ? "active; discovery enabled; transport unix" : "inactive; discovery unavailable; transport disabled";
      ctx.ui.notify(`Gentle Session Bridge: ${state}; protocol v${PROTOCOL_VERSION}`, "info");
    },
  });
}
