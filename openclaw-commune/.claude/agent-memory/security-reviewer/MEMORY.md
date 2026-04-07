# Security Reviewer Memory — OpenClaw Commune Plugin

## Findings Index

- [acp_session_key_truncation.md](acp_session_key_truncation.md) — SHA-256 truncated to 64 bits; birthday collision risk with large binding counts
- [acp_hardcoded_accountid.md](acp_hardcoded_accountid.md) — `resolveAcpBinding` called with hardcoded `"default"` accountId; bindings scoped to real accountIds silently never match
- [acp_mention_bypass_audit.md](acp_mention_bypass_audit.md) — ACP-bound channels skip requireMention; server policy is still enforced (not a bypass), design is intentional
- [acp_startup_logging.md](acp_startup_logging.md) — Startup log emits peer IDs and agentIds at INFO level; acceptable but peer IDs are internal routing details
- [acp_dos_hot_path.md](acp_dos_hot_path.md) — parseCommuneAcpBindings re-parses full config on every inbound message; O(n) per message with no binding count cap
- [acp_type_guard_gaps.md](acp_type_guard_gaps.md) — parseCommuneAcpBindings does not validate peer.kind enum or peer.id string; malformed entries pass filter and reach resolveAcpBinding
- [acp_media_ssrf.md](acp_media_ssrf.md) — sendMedia in channel.ts fetches ctx.mediaUrl with bare fetch(); no validateUrl() call; SSRF risk when agentId controls mediaUrl — **CLOSED** (validateUrl added in current revision, but unbounded blob download still open)
- [fullscan_2026_03_21.md](fullscan_2026_03_21.md) — Full-plugin audit 2026-03-21; new findings: missing encodeURIComponent in replyToThread, unbounded media blob download, missing Content-Type validation, attachment URL not validated, artifact ID not encoded, session key colon-injection ambiguity
- [delta_2026_04_02.md](delta_2026_04_02.md) — Delta review 2026-04-02 (SDK v2026.4.2 migration): unsafe event cast in before_agent_reply, dead "artifacts" switch arm, empty-string token passes validator, users array items not string-validated; all fullscan_2026_03_21 open items confirmed fixed
