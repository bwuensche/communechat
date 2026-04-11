// F057: Generic webhook formatter
// Accepts { content?, username?, avatar_url?, components? }

import type { WebhookFormatterResult } from "@commune/types";

export function formatGeneric(payload: unknown): WebhookFormatterResult {
  const data = payload as Record<string, unknown>;

  const content = typeof data.content === "string" ? data.content : undefined;
  const components = data.components ?? undefined;

  if (!content && !components) {
    throw new Error("Payload must include 'content' or 'components'");
  }

  return {
    content: content || "",
    components,
  };
}
