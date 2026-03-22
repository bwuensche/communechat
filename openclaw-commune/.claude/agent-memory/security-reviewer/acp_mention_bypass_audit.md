---
name: ACP mention bypass — intentional design, server policy still enforced
description: ACP-bound channels skip requireMention; this is intentional and server/channel allowlist policy still applies first
type: project
---

`shouldProcess` (inbound.ts:352-366): if `result.bound` is true, the function returns `true` immediately without checking `requireMention`. Server policy (allowlist, channel rules, user rules) is enforced BEFORE the ACP check at lines 347-350. So a message from an unauthorized server or denied channel still returns false before reaching the ACP bypass.

Design is correct and matches Discord's behavior (see message-handler.preflight.acp-bindings.test.ts which explicitly tests that ACP-bound channels accept messages without mention).

The mention bypass is scoped to messages that have already passed server/channel/user policy. There is no path to bypass server policy via ACP.

**How to apply:** Do not flag the requireMention bypass in ACP-bound channels as a vulnerability. It is intentional product behavior with correct layering.
