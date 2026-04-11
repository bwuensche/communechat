---
name: F057 Webhooks RPC escape hatch
description: Webhook store uses `as any` cast on the server RPC route because gateway webhook module files don't exist yet
type: project
---

The webhook store (`apps/web/src/stores/webhooks.ts`) casts `api.api.v1.servers[":serverId"]` to `any` as `webhookApi` because the backend gateway route files (`apps/gateway/src/modules/webhooks/routes.ts` etc.) were being built in parallel and not yet compiled when the frontend was implemented.

**Why:** The Hono RPC AppType is derived from the actual gateway route files. Without those files, TypeScript has no type for the `.webhooks` sub-path on a server route. A narrow `as any` cast (named `webhookApi`) was used rather than scattering `@ts-expect-error` comments.

**How to apply:** Once the backend webhook route files exist and compile, remove the `webhookApi` cast and replace all `webhookApi.webhooks.*` calls with the properly-typed `api.api.v1.servers[":serverId"].webhooks.*` form. TypeScript will flag any mismatch immediately.
