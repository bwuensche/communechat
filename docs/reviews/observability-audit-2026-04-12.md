# Observability Audit Report

**Date**: 2026-04-12
**Status**: P0 findings remediated (2026-04-12). P1/P2 remain for future work.
**Scope**: All backend services (gateway, admin-gateway, platform, WebSocket handlers, background jobs)
**Audited against**: `docs/concepts/observability.md`, `docs/concepts/logging.md`, `docs/adr/007-audit-logging.md`

---

## Executive Summary

| Concern    | P0  | P1  | P2  | Status                                                                      |
| ---------- | --- | --- | --- | --------------------------------------------------------------------------- |
| Logging    | 4   | 4   | 6   | ~72% of service files have logging, but critical gaps in error paths        |
| Metrics    | 12  | 14  | 3   | Only HTTP/WS/pubsub/auth-failures instrumented; high-throughput paths blind |
| Audit logs | 13  | 6   | —   | 27 operations in the action enum lack actual audit logging                  |

---

## P0 Findings — Production Blindspots

### Logging

| ID  | Module            | File                                           | Finding                                                                         | Fix                                            |
| --- | ----------------- | ---------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------- |
| L01 | presence          | `modules/presence/service.ts:220,292,705`      | 3 catch blocks silently swallow Redis pipeline errors; no logger imported       | Import logger, add `log.error()` to each catch |
| L02 | avatars           | `modules/avatars/routes.ts`                    | Zero logging — S3 fetch, DB lookup, proxy errors all silent                     | Add logger, log errors in S3/DB paths          |
| L03 | admin-gw auth     | `admin-gateway/modules/auth/routes.ts:179,376` | Password verification and session deletion catch blocks unlogged (security ops) | Add `authLog.error()` to both catches          |
| L04 | admin-gw feedback | `admin-gateway/modules/feedback/routes.ts:159` | Catch block in admin assignee fetch without logging                             | Add `log.error()`                              |

### Metrics

| ID  | Metric                               | Type      | Labels               | Module                  | Why P0                                    |
| --- | ------------------------------------ | --------- | -------------------- | ----------------------- | ----------------------------------------- |
| M01 | `commune_messages_created_total`     | Counter   | —                    | messages/service.ts     | Can't detect ingestion rate drops or spam |
| M02 | `commune_files_uploaded_total`       | Counter   | `content_type`       | files/service.ts        | Storage exhaustion undetected             |
| M03 | `commune_files_upload_size_bytes`    | Histogram | `content_type`       | files/service.ts        | Anomalous file sizes undetected           |
| M04 | `commune_search_queries_total`       | Counter   | `query_type`         | search/service.ts       | Search abuse/degradation invisible        |
| M05 | `commune_search_duration_seconds`    | Histogram | `query_type`         | search/service.ts       | Slow search undetectable                  |
| M06 | `commune_dms_messages_created_total` | Counter   | —                    | dms/service.ts          | DM throughput blind                       |
| M07 | `commune_presence_updates_total`     | Counter   | —                    | presence/service.ts     | Presence storms undetectable              |
| M08 | `commune_jobs_total`                 | Counter   | `job_name`, `status` | jobs/\*.ts              | Silent job failures                       |
| M09 | `commune_jobs_duration_seconds`      | Histogram | `job_name`, `status` | jobs/\*.ts              | Job degradation invisible                 |
| M10 | `commune_rate_limit_hits_total`      | Counter   | `action`             | gateway-shared redis.ts | Abuse patterns invisible                  |
| M11 | `commune_messages_deleted_total`     | Counter   | —                    | messages/service.ts     | Bulk deletion undetected                  |
| M12 | `commune_messages_updated_total`     | Counter   | —                    | messages/service.ts     | Edit spam undetected                      |

### Audit Logs

| ID  | Operation                  | File                                   | Finding                                              |
| --- | -------------------------- | -------------------------------------- | ---------------------------------------------------- |
| A01 | Server update              | `servers/service.ts:347-389`           | `updateServer()` — no audit trail                    |
| A02 | Server deletion            | `servers/service.ts:394-422`           | `deleteServer()` — no audit trail                    |
| A03 | Channel creation           | `channels/service.ts:236-336`          | `createChannel()` — no audit trail                   |
| A04 | Channel update             | `channels/service.ts:341-437`          | `updateChannel()` — no audit trail                   |
| A05 | Channel deletion           | `channels/service.ts:438-467`          | `deleteChannel()` — no audit trail                   |
| A06 | Category creation          | `channels/service.ts:64-132`           | `createCategory()` — no audit trail                  |
| A07 | Category update            | `channels/service.ts:137-195`          | `updateCategory()` — no audit trail                  |
| A08 | Category deletion          | `channels/service.ts:200-222`          | `deleteCategory()` — no audit trail                  |
| A09 | Permission override set    | `channels/override-service.ts:105-203` | `setChannelOverride()` — no audit trail              |
| A10 | Permission override delete | `channels/override-service.ts:204+`    | `deleteChannelOverride()` — no audit trail           |
| A11 | Message mod-delete         | `messages/service.ts:827-886`          | Moderator deleting others' messages — no audit trail |
| A12 | Role reordering            | `roles/service.ts:452-518`             | `reorderRoles()` — no audit trail                    |
| A13 | Password change            | `auth/service.ts:485-530`              | Security-critical, no audit trail                    |

---

## P1 Findings — Operational Gaps

### Logging

| ID  | Module            | File                                               | Finding                                                        | Fix                                          |
| --- | ----------------- | -------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------- |
| L05 | admin-gw feedback | `admin-gateway/modules/feedback/service.ts`        | 7 catch blocks return `err()` without logging error details    | Add `log.error()` before each `return err()` |
| L06 | WS typing         | `ws/typing-service.ts:52,78,112`                   | 3 catch blocks silently ignore JSON.parse failures             | Add `wsLog.error()`                          |
| L07 | WS connection-mgr | `ws/connection-manager.ts:403,448,474,496,579,629` | Multiple catch blocks in subscription handlers without logging | Add `wsLog.error()` to each                  |
| L08 | WS handler        | `ws/websocket-handler.ts:276`                      | Fire-and-forget activity record error not logged               | Log in `.catch()`                            |

### Metrics

| ID  | Metric                                       | Type      | Labels                  | Module                     | Why P1                                |
| --- | -------------------------------------------- | --------- | ----------------------- | -------------------------- | ------------------------------------- |
| M13 | `commune_auth_registrations_total`           | Counter   | —                       | auth/service.ts            | Bot registration attacks undetectable |
| M14 | `commune_auth_token_refreshes_total`         | Counter   | `status`                | auth/service.ts            | Session churn spikes invisible        |
| M15 | `commune_auth_email_verifications_total`     | Counter   | `status`                | auth/service.ts            | Email deliverability issues hidden    |
| M16 | `commune_tokens_created_total`               | Counter   | —                       | tokens/service.ts          | Token creation spike (leak indicator) |
| M17 | `commune_tokens_revoked_total`               | Counter   | —                       | tokens/service.ts          | Token lifecycle invisible             |
| M18 | `commune_voice_participants_active`          | Gauge     | —                       | voice/service.ts           | No capacity alerts for voice          |
| M19 | `commune_voice_participants_joined_total`    | Counter   | —                       | voice/service.ts           | Voice adoption/issues invisible       |
| M20 | `commune_embeddings_queue_depth`             | Gauge     | —                       | embeddings/service.ts      | Embedding backlog undetectable        |
| M21 | `commune_embeddings_total`                   | Counter   | `status`                | embeddings/service.ts      | Embedding failures invisible          |
| M22 | `commune_reactions_added_total`              | Counter   | —                       | reactions/service.ts       | Reaction spam undetectable            |
| M23 | `commune_webhooks_deliveries_total`          | Counter   | `status`, `source_type` | webhooks/ingest-service.ts | Delivery failures invisible           |
| M24 | `commune_webhooks_delivery_duration_seconds` | Histogram | `source_type`           | webhooks/ingest-service.ts | Webhook latency untracked             |
| M25 | `commune_tokens_verified_total`              | Counter   | `status`                | tokens/service.ts          | API token auth failures hidden        |
| M26 | `commune_voice_screenshare_active`           | Gauge     | —                       | voice/service.ts           | Screenshare incidents invisible       |

### Audit Logs

| ID  | Operation                      | File                                   | Finding                                       |
| --- | ------------------------------ | -------------------------------------- | --------------------------------------------- |
| A14 | API token creation             | `tokens/service.ts:32-96`              | Security credential creation — no audit trail |
| A15 | API token revocation           | `tokens/service.ts:172+`               | Token revocation — no audit trail             |
| A16 | Message pinning                | `pins/service.ts:54-129`               | Pin/unpin — action in enum but not logged     |
| A17 | Invite creation                | `servers/service.ts:427-476`           | Invite creation — not logged                  |
| A18 | Feedback deletion (admin)      | `admin-gw feedback/service.ts:341-369` | Admin deletes report — no trail               |
| A19 | Feedback status update (admin) | `admin-gw feedback/service.ts:288-340` | Admin changes status — no trail               |

---

## P2 Findings — Nice-to-Have

### Logging

| ID  | Finding                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------- |
| L09 | `platform/graceful-shutdown.ts:63,72,80,86` — shutdown sequence catch blocks unlogged                                           |
| L10 | `platform/image.ts:43,76,134` — image processing errors unlogged                                                                |
| L11 | `platform/audio.ts:62` — audio processing error unlogged                                                                        |
| L12 | `ws/soundboard-handlers.ts:139` — fire-and-forget publish without error logging                                                 |
| L13 | `ws/pin-handlers.ts:95,148` — fire-and-forget publishes without error logging                                                   |
| L14 | `ws/message-handlers.ts:118,173,220` and `ws/reaction-handlers.ts:98,114,174` — fire-and-forget publishes without error logging |

### Metrics

| ID  | Metric                                 | Type    | Module   |
| --- | -------------------------------------- | ------- | -------- |
| M27 | `commune_csrf_failures_total`          | Counter | csrf.ts  |
| M28 | `commune_admin_user_suspensions_total` | Counter | admin-gw |
| M29 | `commune_admin_operations_total`       | Counter | admin-gw |

---

## Already Compliant

These areas passed the audit:

**Logging**: auth module, channels, DMs, messages, files, voice, webhooks, search, servers, roles, invites, threads, pins, feedback, read-state, soundboard, tokens, embeddings, all background jobs

**Metrics**: HTTP request duration/count, WS connection/server/channel gauges, WS message counter, pub/sub event counter, auth login failures counter, build info

**Audit logs**: Role create/update/delete, member role assignment, member nickname update, webhook create/update/delete/regenerate, global admin operations (create user, suspend, grant/revoke admin, platform settings)

---

## Implementation Approach

### Phase 1: Logging fixes (low effort, high impact)

Fix P0 logging gaps first — these are mostly adding `log.error()` to existing catch blocks. Can be done module-by-module in a single PR.

### Phase 2: Core metrics (medium effort)

Add P0 metrics to `packages/gateway-shared/src/metrics.ts` factory. Wire into service files via counter injection pattern. Priority order:

1. Message/DM/file counters (core throughput visibility)
2. Rate limit hit counter (security visibility)
3. Job counters + histograms (background job visibility)
4. Search counters + histogram (performance visibility)

### Phase 3: Audit log backfill (medium effort)

Add `createAuditLog()` calls to the 13 P0 operations. Most already have the data available — just need the audit call added within the existing transaction. New action types needed: `PASSWORD_CHANGED`, `API_TOKEN_CREATED`, `API_TOKEN_REVOKED`.

### Phase 4: P1 logging + metrics

Address remaining operational gaps.

### Label cardinality notes

- `content_type` bounded by `ALLOWED_FILE_TYPES` constant
- `query_type` bounded enum: `text_search`, `vector_search`
- `job_name` bounded: `idle_detection`, `cleanup_deleted_servers`, `cleanup_orphaned_files`, `permission_projection`
- `status` bounded: `success`, `failure`
- `source_type` bounded: `github`, `gitlab`, `alertmanager`, `grafana`, `generic`
- `action` for rate limits bounded by route-level rate limit action names
