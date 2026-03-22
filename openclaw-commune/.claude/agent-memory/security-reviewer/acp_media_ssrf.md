---
name: SSRF via unvalidated mediaUrl in sendMedia action
description: channel.ts sendMedia fetches ctx.mediaUrl with bare globalThis.fetch() without calling validateUrl(); an agent-controlled mediaUrl could reach RFC-1918 addresses
type: project
---

`channel.ts:144` calls `fetch(ctx.mediaUrl)` directly. The `runtime.ts` module has a `validateUrl()` function that blocks RFC-1918, loopback, and link-local ranges, but it is not called here.

If an agent (or a compromised outbound context) passes a `mediaUrl` pointing to an internal service (e.g. `http://192.168.1.1/admin`), the plugin's Node/Bun process will make that request from the server's network.

**Why:** `ctx.mediaUrl` originates from OpenClaw outbound context which is controlled by agent tool calls. The existing SSRF protection in runtime.ts was specifically written for user-supplied baseUrl/path values. The sendMedia code path bypasses it.

**How to apply:** Add `validateUrl(ctx.mediaUrl)` before the `fetch()` call in the sendMedia branch. This is the highest-priority finding from the ACP audit.
