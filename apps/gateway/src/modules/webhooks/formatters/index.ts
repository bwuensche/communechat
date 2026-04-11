// F057: Webhook formatter registry
// Maps webhook types to formatter functions

import type { WebhookFormatterResult } from "@commune/types";
import { formatGeneric } from "./generic";
import { formatAlertmanager } from "./alertmanager";
import { formatGrafana } from "./grafana";

type FormatterFn = (payload: unknown) => WebhookFormatterResult;

const formatters = new Map<string, FormatterFn>([
  ["generic", formatGeneric],
  ["alertmanager", formatAlertmanager],
  ["grafana", formatGrafana],
]);

export function registerFormatter(type: string, fn: FormatterFn): void {
  formatters.set(type, fn);
}

export function getFormatter(type: string): FormatterFn | undefined {
  return formatters.get(type);
}
