import type { MessageTarget } from "./types/plugin-sdk.js";

/**
 * Parse an adapter "to" string like "channel:123", "dm:userId", "thread:456"
 * into a MessageTarget for the outbound functions.
 */
export function parseTarget(to: string): MessageTarget {
  const colonIdx = to.indexOf(":");
  if (colonIdx === -1) {
    return { type: "channel", id: to };
  }

  const prefix = to.slice(0, colonIdx);
  const id = to.slice(colonIdx + 1);

  switch (prefix) {
    case "dm":
      return { type: "dm", id, userId: id };
    case "thread":
      return { type: "thread", id };
    case "channel":
    default:
      return { type: "channel", id };
  }
}
