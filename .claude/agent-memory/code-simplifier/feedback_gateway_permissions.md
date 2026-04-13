---
name: Gateway permission check pattern
description: Always use checkPermission() for simple permission gates; getUserServerPermissions + hasPermission is for complex multi-step logic
type: feedback
---

The platform already exposes `checkPermission(userId, serverId, required, errorMessage)` in `apps/gateway/src/platform/permissions.ts`. New service functions that need a simple "user must have permission X" gate should call that directly instead of the two-step `getUserServerPermissions` + `hasPermission`.

**Why:** `createBinding`, `updateBinding`, and `deleteBinding` all started with the two-step pattern; after review they were simplified to `checkPermission`. The pattern is well established in the codebase.

**How to apply:** Only keep the two-step form when the returned `UserPermissions` object is needed downstream (e.g. checking role position), or when the owner-bypass pattern means you might not need to call permissions at all.
