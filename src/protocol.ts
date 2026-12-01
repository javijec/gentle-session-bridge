/** Version negotiation only. No wire transport is enabled in stage 1. */
export const PROTOCOL_VERSION = 1 as const;

export interface Hello {
  type: "hello";
  version: typeof PROTOCOL_VERSION;
}

export function isHello(value: unknown): value is Hello {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.type === "hello" && record.version === PROTOCOL_VERSION;
}
