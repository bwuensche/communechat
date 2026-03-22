---
name: ACP startup logging — peer IDs and agentIds at INFO level
description: index.ts logs each binding's peer kind, peer ID, and agentId at INFO; this is operational data, not secrets, but logged to persistent logs
type: project
---

`index.ts:42-44` logs:

```
[commune]   channel:abc-uuid-123 → agent:my-agent (persistent)
```

`peer.id` is a Commune channel/thread/DM UUID. `agentId` is the OpenClaw agent name. Neither is a credential or secret. This is standard operational startup logging consistent with how Discord logs guild/channel bindings.

No remediation required. Informational only.

**How to apply:** Do not flag as information disclosure unless the deployment context treats channel IDs as confidential (non-standard).
