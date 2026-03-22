---
name: ACP hardcoded accountId "default"
description: shouldProcess and sessionKeyFor both pass the literal string "default" as accountId to resolveAcpBinding, so bindings configured under any other accountId silently never match
type: project
---

Both `shouldProcess` (inbound.ts:359) and `sessionKeyFor` (inbound.ts:411) call `resolveAcpBinding(bindings, "default", ...)`.
The `AcpBindingConfig.match.accountId` field is validated as a string in `parseCommuneAcpBindings`, so any binding with `accountId !== "default"` will never match, routing those messages through the standard (non-ACP) path without any error.

**Why:** This is a silent logic failure — no exception, no log. An operator who configures a named account binding expecting ACP routing will instead get standard mention-gated routing. The security concern is the inverse: if a binding is supposed to restrict a channel to ACP-only processing and the accountId mismatch causes the bind check to fail, the requireMention gate is applied instead of the ACP bypass — so the channel behaves differently than configured.

**How to apply:** Flag this in any review touching inbound.ts or acp.ts. The fix is to thread the real `accountId` (from `ResolvedCommuneAccount`) through to both call sites.
