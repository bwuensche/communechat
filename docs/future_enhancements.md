# Future Enhancements

> Prioritized improvement recommendations for Commune based on codebase analysis and identified gaps.

**Generated**: 2026-01-15
**Scope**: F018-F020 (Plugin System) and cross-cutting concerns

---

## Summary

| Category | High Priority | Medium Priority | Low Priority |
|----------|--------------|-----------------|--------------|
| UX | 2 | 2 | 1 |
| Reliability/Performance | 2 | 3 | 1 |
| Security/Compliance | 3 | 2 | 1 |
| Developer Experience | 1 | 3 | 2 |
| Product/Business | 2 | 2 | 1 |

---

## (A) UX Enhancements

### A1. Plugin Marketplace UI

**Rationale**: Currently plugins can only be installed via API. A marketplace UI would significantly improve discoverability and adoption. The backend (F020b) supports search, category filtering, and download counts - all ready for UI consumption.

**Evidence**:
- [apps/gateway/src/routes/plugin-routes.ts](apps/gateway/src/routes/plugin-routes.ts): `GET /plugins` supports pagination, category filter
- [BACKLOG.md](BACKLOG.md): F022a/F022b (Marketplace Backend/UI) marked as ⏸️ Blocked

**Effort**: M (Medium - 2-3 weeks)
**Risk**: Low
**Dependencies**: F021a (Permission Enforcement) must be completed first

**Implementation Starting Points**:
- Create `apps/web/src/components/PluginMarketplace/` directory
- Add `pluginMarketplace.ts` Zustand store
- Reference existing `PluginsTab.tsx` patterns
- Follow design system tokens per [packages/design-system/DESIGN_SYSTEM.md](packages/design-system/DESIGN_SYSTEM.md)

---

### A2. Plugin Command Autocomplete Improvements

**Rationale**: The current command autocomplete shows max 8 results with basic name matching. Users would benefit from fuzzy matching, recent commands, and command previews.

**Evidence**:
- [apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx](apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx): Limited to `filter` + `slice(0, 8)`
- No usage analytics for frequently-used commands

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add fuzzy search library (e.g., `fuse.js`)
- Store recent commands in localStorage
- Add command preview panel showing options before selection

---

### A3. Plugin Panel Theming Support

**Rationale**: Plugin panels render HTML but cannot access the host app's theme. Panels may clash visually with the app's dark/light mode.

**Evidence**:
- [apps/web/src/lib/sanitize.ts](apps/web/src/lib/sanitize.ts): Sanitizes HTML but doesn't inject CSS variables
- Plugin panels receive no context about current theme

**Effort**: S (Small - 3-5 days)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Inject CSS custom properties into panel iframe/container
- Provide `Commune.context.theme` to plugins
- Document recommended CSS variables for plugin authors

---

### A4. Drag-and-Drop Plugin Reordering

**Rationale**: Server admins cannot reorder installed plugins. Plugin priority matters for command name conflicts.

**Evidence**:
- [apps/web/src/components/ServerSettings/PluginsTab.tsx](apps/web/src/components/ServerSettings/PluginsTab.tsx): No drag-drop implementation
- No `position` column in `installed_plugins` table

**Effort**: M (Medium - 1-2 weeks)
**Risk**: Low
**Dependencies**: Database migration for position column

**Implementation Starting Points**:
- Add `position INTEGER` to `installed_plugins` table
- Use existing drag-drop patterns from channel reordering
- Update `plugin-service.ts` with reorder endpoint

---

### A5. Plugin Settings Quick Actions

**Rationale**: Currently, configuring a plugin requires opening a modal. Common actions (enable/disable) could be inline.

**Evidence**:
- [apps/web/src/components/PluginConfigModal/PluginConfigModal.tsx](apps/web/src/components/PluginConfigModal/PluginConfigModal.tsx): Full modal for any config change
- Toggle switch exists but modal needed for other settings

**Effort**: S (Small - 3-5 days)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add inline quick toggles for boolean config options
- Keep modal for complex JSON configuration
- Reference existing toggle patterns in app

---

## (B) Reliability/Performance Enhancements

### B1. Plugin Sandbox Memory Monitoring

**Rationale**: Current sandbox has 128MB limit but no visibility into actual usage. Memory-intensive plugins could be identified and optimized.

**Evidence**:
- [services/plugins/src/lib/sandbox/isolate-manager.ts](services/plugins/src/lib/sandbox/isolate-manager.ts): Sets limit but doesn't expose metrics
- No dashboard for sandbox resource consumption

**Effort**: M (Medium - 1-2 weeks)
**Risk**: Medium (requires QuickJS internals knowledge)
**Dependencies**: QuickJS memory introspection APIs

**Implementation Starting Points**:
- Expose memory stats from QuickJS isolate
- Add `/sandbox/:id/metrics` endpoint
- Create admin dashboard widget for top memory consumers

---

### B2. Event Router Rate Limiting

**Rationale**: A misbehaving plugin could overwhelm the event router. No per-plugin rate limiting exists.

**Evidence**:
- [services/plugins/src/services/event-router.ts](services/plugins/src/services/event-router.ts): No rate limiting on event delivery
- Plugin handlers execute without throttling

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: Redis for token bucket implementation

**Implementation Starting Points**:
- Add token bucket rate limiter (e.g., 100 events/minute)
- Store rate limit state in Redis
- Return 429 to plugins exceeding limits
- Add configurable limits per plugin category

---

### B3. Plugin Storage Batch Operations

**Rationale**: Plugins needing to update multiple keys must make N sequential requests. Batch operations would reduce latency.

**Evidence**:
- [services/plugins/src/services/storage-service.ts](services/plugins/src/services/storage-service.ts): Single key operations only
- No `multiSet` or `multiGet` endpoints

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add `POST /storage/batch` endpoint
- Support `{ operations: [{ op: 'set', key, value }, { op: 'delete', key }] }`
- Atomic transaction for all-or-nothing semantics

---

### B4. Sandbox Warm Pool

**Rationale**: Creating a new QuickJS isolate takes ~50-100ms. A pre-warmed pool would reduce cold start latency.

**Evidence**:
- [services/plugins/src/lib/sandbox/isolate-manager.ts](services/plugins/src/lib/sandbox/isolate-manager.ts): Creates isolates on-demand
- No pooling or pre-warming strategy

**Effort**: M (Medium - 2 weeks)
**Risk**: Medium (memory overhead for unused isolates)
**Dependencies**: None

**Implementation Starting Points**:
- Maintain pool of 5-10 initialized isolates
- Clone and configure on plugin install
- Implement LRU eviction for pool management

---

### B5. Event Delivery Retry Queue

**Rationale**: If a plugin handler fails, the event is lost. A retry queue with exponential backoff would improve reliability.

**Evidence**:
- [services/plugins/src/services/event-router.ts](services/plugins/src/services/event-router.ts): Events routed directly, no persistence
- No dead letter queue for failed deliveries

**Effort**: M (Medium - 2 weeks)
**Risk**: Medium (complexity of distributed retry logic)
**Dependencies**: Redis Streams or similar queue

**Implementation Starting Points**:
- Use Redis Streams for durable event queue
- Implement exponential backoff (1s, 2s, 4s, 8s)
- Max 5 retries before dead letter
- Add admin endpoint to view/replay dead letters

---

### B6. Plugin Hot Reload

**Rationale**: Plugin code changes require uninstall/reinstall cycle. Hot reload would improve developer experience.

**Evidence**:
- [services/plugins/src/services/sandbox-service.ts](services/plugins/src/services/sandbox-service.ts): No reload mechanism
- Must uninstall and reinstall to update code

**Effort**: M (Medium - 2 weeks)
**Risk**: Medium (state preservation during reload)
**Dependencies**: Sandbox service refactoring

**Implementation Starting Points**:
- Add `POST /plugins/:id/reload` endpoint
- Preserve storage and config during reload
- Re-register commands/panels from new code
- Emit `plugin:reloaded` event

---

## (C) Security/Compliance Enhancements

### C1. Plugin Code Signing

**Rationale**: Plugins load code from arbitrary URLs. Code signing would verify plugin authenticity and prevent tampering.

**Evidence**:
- [services/plugins/src/lib/sandbox/plugin-loader.ts](services/plugins/src/lib/sandbox/plugin-loader.ts): Fetches code from `entryPoint` URL without verification
- No signature validation

**Effort**: L (Large - 3-4 weeks)
**Risk**: Medium (key management complexity)
**Dependencies**: PKI infrastructure, key storage

**Implementation Starting Points**:
- Add `signature` column to `plugins` table
- Implement Ed25519 signature verification
- Create plugin signing CLI tool for developers
- Reject unsigned plugins in production mode

---

### C2. Plugin Network Access Control

**Rationale**: Plugins cannot make HTTP requests (blocked), but legitimate use cases exist (webhooks, APIs). Controlled network access would enable new plugin types.

**Evidence**:
- [services/plugins/src/lib/sandbox/plugin-api-bridge.ts](services/plugins/src/lib/sandbox/plugin-api-bridge.ts): No `fetch` or HTTP APIs exposed
- Plugins limited to storage and events only

**Effort**: L (Large - 3-4 weeks)
**Risk**: High (security implications of outbound requests)
**Dependencies**: Proxy service, allowlist management

**Implementation Starting Points**:
- Add `networkAccess` permission type
- Implement HTTP proxy service with domain allowlisting
- Expose `Commune.http.fetch()` for approved domains
- Rate limit outbound requests per plugin

---

### C3. Plugin Action Audit Logging

**Rationale**: F017 (Audit Logs) covers admin actions but not plugin actions. Compliance requires tracking what plugins do.

**Evidence**:
- [docs/features/f017-audit-logs.md](docs/features/f017-audit-logs.md): No plugin action types defined
- Plugin commands and events not logged

**Effort**: M (Medium - 2 weeks)
**Risk**: Low
**Dependencies**: F017 integration

**Implementation Starting Points**:
- Add `PLUGIN_COMMAND_EXECUTED`, `PLUGIN_EVENT_HANDLED` action types
- Log to existing `audit_logs` table
- Include plugin ID, command/event name, execution time
- Add filter by plugin ID in audit UI

---

### C4. Storage Encryption at Rest

**Rationale**: Plugin storage contains potentially sensitive data. Encryption at rest would meet compliance requirements.

**Evidence**:
- [services/plugins/src/services/storage-service.ts](services/plugins/src/services/storage-service.ts): JSONB stored as plaintext
- PostgreSQL column-level encryption not used

**Effort**: M (Medium - 2 weeks)
**Risk**: Medium (key management, performance)
**Dependencies**: KMS or secret management

**Implementation Starting Points**:
- Add encryption layer in storage service
- Use AES-256-GCM with per-server keys
- Store keys in Azure Key Vault or similar
- Transparent encryption/decryption on get/set

---

### C5. Content Security Policy for Panels

**Rationale**: Plugin panels render HTML which could attempt to load external resources. CSP would restrict what panels can do.

**Evidence**:
- [apps/web/src/lib/sanitize.ts](apps/web/src/lib/sanitize.ts): DOMPurify removes scripts but allows images
- No CSP headers on panel content

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add CSP meta tag to panel container: `default-src 'self'; img-src data: https:;`
- Sandbox panels in iframe with `sandbox` attribute
- Document CSP restrictions for plugin developers

---

### C6. Permission Scope Refinement

**Rationale**: Current permissions are coarse (e.g., `readMessages` grants access to all channels). Channel-scoped permissions would enable least-privilege.

**Evidence**:
- [packages/types/src/plugins/index.ts](packages/types/src/plugins/index.ts): Permissions are server-wide
- No channel or category scoping

**Effort**: L (Large - 4+ weeks)
**Risk**: High (breaking change to permission model)
**Dependencies**: Permission UI redesign

**Implementation Starting Points**:
- Add `scope: { type: 'server' | 'channel' | 'category', ids?: string[] }` to permissions
- Migrate existing permissions to server scope
- Update event router to filter by scope
- Create channel picker in permission grant UI

---

## (D) Developer Experience Enhancements

### D1. Plugin SDK Package

**Rationale**: Plugin developers must guess the Commune API from documentation. A TypeScript SDK would provide autocomplete and type checking.

**Evidence**:
- [packages/types/src/plugins/index.ts](packages/types/src/plugins/index.ts): Types exist but not packaged
- No `@commune/plugin-sdk` package

**Effort**: M (Medium - 2 weeks)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Create `packages/plugin-sdk/` with TypeScript declarations
- Publish to npm as `@commune/plugin-sdk`
- Include type definitions for all Commune.* APIs
- Add JSDoc comments for IDE tooltips

---

### D2. Plugin Development Server

**Rationale**: Plugin developers must deploy to test. A local dev server would speed iteration.

**Evidence**:
- No local development tooling for plugins
- Must use external hosting for `entryPoint` URL

**Effort**: M (Medium - 2-3 weeks)
**Risk**: Low
**Dependencies**: Plugin SDK (D1)

**Implementation Starting Points**:
- Create `@commune/plugin-dev-server` package
- Serve plugin code with hot reload
- Mock Commune APIs for local testing
- CLI: `commune-plugin dev --port 3100`

---

### D3. Plugin Template Generator

**Rationale**: Starting a new plugin from scratch is tedious. A scaffolding tool would standardize structure.

**Evidence**:
- No plugin templates in repository
- Plugin structure undocumented

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: Plugin SDK (D1)

**Implementation Starting Points**:
- Create `create-commune-plugin` CLI package
- Templates: basic, command-only, panel-only, full
- Generate TypeScript config, package.json, example code
- Include README with deployment instructions

---

### D4. Frontend Component Testing Infrastructure

**Rationale**: No React component tests exist for plugin UI. Testing infrastructure would improve confidence.

**Evidence**:
- [services/plugins/src/services/*.test.ts](services/plugins/src/services/): Backend tests only
- No `*.test.tsx` files in `apps/web/`

**Effort**: M (Medium - 2 weeks)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add React Testing Library, vitest-dom
- Create test utilities for Zustand store mocking
- Start with `PluginsTab.test.tsx`, `CommandAutocomplete.test.tsx`
- Target 80% coverage for plugin UI components

---

### D5. API Documentation Generation

**Rationale**: Plugin API is documented manually. Auto-generated docs from types would stay in sync.

**Evidence**:
- [docs/features/f020-plugin-system.md](docs/features/f020-plugin-system.md): Manual API documentation
- TypeScript types not used for doc generation

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Use TypeDoc or similar for API reference
- Generate from `packages/types/src/plugins/`
- Publish to docs site or README
- CI: Regenerate on type changes

---

### D6. Integration Test Suite

**Rationale**: Unit tests exist but no integration tests covering full plugin lifecycle.

**Evidence**:
- 75 unit tests in `services/plugins/`
- No install→execute→uninstall flow tests

**Effort**: M (Medium - 2 weeks)
**Risk**: Low
**Dependencies**: Test fixtures, database reset

**Implementation Starting Points**:
- Create `tests/integration/plugins/` directory
- Test: Install plugin → Execute command → Check storage → Uninstall
- Use test database with rollback between tests
- Run in CI with PostgreSQL + Redis services

---

## (E) Product/Business Enhancements

### E1. Plugin Analytics Dashboard

**Rationale**: No visibility into plugin usage. Metrics would inform plugin recommendations and identify popular features.

**Evidence**:
- `download_count` tracked but not usage stats
- No execution count, error rate, or latency metrics

**Effort**: M (Medium - 2-3 weeks)
**Risk**: Low
**Dependencies**: Metrics storage (InfluxDB, TimescaleDB)

**Implementation Starting Points**:
- Track: installs, uninstalls, command executions, errors
- Store in time-series database
- Create admin dashboard with charts
- Plugin leaderboard by usage

---

### E2. Plugin Revenue Sharing

**Rationale**: No monetization path for plugin developers. Revenue sharing would incentivize quality plugins.

**Evidence**:
- All plugins are free
- No payment integration

**Effort**: L (Large - 4+ weeks)
**Risk**: High (payment processing, legal)
**Dependencies**: Payment provider (Stripe), tax handling

**Implementation Starting Points**:
- Add `price` field to plugins table (null = free)
- Integrate Stripe Connect for plugin developers
- Implement purchase flow with receipts
- Revenue split: 70% developer, 30% platform

---

### E3. Plugin Review System

**Rationale**: No way for users to rate plugins. Reviews would improve discoverability and trust.

**Evidence**:
- `download_count` exists but no ratings
- No feedback mechanism

**Effort**: M (Medium - 2 weeks)
**Risk**: Low
**Dependencies**: Moderation for review content

**Implementation Starting Points**:
- Add `plugin_reviews` table (userId, pluginId, rating, comment)
- Calculate average rating, display in marketplace
- Allow one review per user per plugin
- Add moderation for inappropriate reviews

---

### E4. Plugin Categories Expansion

**Rationale**: Current categories are limited (5 types). More granular categorization would improve discovery.

**Evidence**:
- [packages/types/src/plugins/index.ts](packages/types/src/plugins/index.ts): `moderation|fun|utilities|integrations|productivity`
- No subcategories or tags

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: None

**Implementation Starting Points**:
- Add `tags` JSONB array to plugins table
- Define tag taxonomy (gaming, music, ai, social, etc.)
- Update marketplace filters to use tags
- Allow multi-tag filtering

---

### E5. Featured Plugins Program

**Rationale**: No way to highlight quality plugins. A featured program would reward good plugins and guide users.

**Evidence**:
- No featured flag or curation
- All plugins equal in visibility

**Effort**: S (Small - 1 week)
**Risk**: Low
**Dependencies**: Admin tooling

**Implementation Starting Points**:
- Add `featured BOOLEAN` and `featuredAt TIMESTAMP` to plugins
- Admin endpoint to set/unset featured status
- Featured section at top of marketplace
- Rotate featured plugins weekly

---

## Priority Matrix

### High Priority (Implement First)

| ID | Enhancement | Effort | Risk | Business Value |
|----|-------------|--------|------|----------------|
| A1 | Plugin Marketplace UI | M | Low | High - enables discoverability |
| C1 | Plugin Code Signing | L | Medium | High - security critical |
| C3 | Plugin Action Audit Logging | M | Low | High - compliance |
| D1 | Plugin SDK Package | M | Low | High - developer adoption |
| E1 | Plugin Analytics Dashboard | M | Low | High - product insights |

### Medium Priority (Next Phase)

| ID | Enhancement | Effort | Risk | Business Value |
|----|-------------|--------|------|----------------|
| B2 | Event Router Rate Limiting | S | Low | Medium - reliability |
| B5 | Event Delivery Retry Queue | M | Medium | Medium - reliability |
| C2 | Plugin Network Access Control | L | High | Medium - enables use cases |
| D4 | Frontend Component Testing | M | Low | Medium - quality |
| E3 | Plugin Review System | M | Low | Medium - trust |

### Lower Priority (Future)

| ID | Enhancement | Effort | Risk | Business Value |
|----|-------------|--------|------|----------------|
| A5 | Plugin Settings Quick Actions | S | Low | Low - UX polish |
| B4 | Sandbox Warm Pool | M | Medium | Low - perf optimization |
| C6 | Permission Scope Refinement | L | High | Low - advanced use case |
| D6 | Integration Test Suite | M | Low | Low - quality |
| E2 | Plugin Revenue Sharing | L | High | Medium - monetization |

---

## Notes

### Infrastructure Assumptions

This analysis assumes the system will remain deployed on current infrastructure:
- **Database**: PostgreSQL 16
- **Cache/Pub-Sub**: Redis 7
- **Runtime**: Bun (not Node.js)
- **Sandbox**: QuickJS WebAssembly

The system is deployed on Hetzner Cloud (see [HOSTING.md](../HOSTING.md)):
- **Server**: CX42 (8 vCPU, 16 GB RAM, 160 GB NVMe)
- **Storage**: Hetzner Object Storage (S3-compatible)
- **Networking**: Docker with host networking for LiveKit

### Version Compatibility

Enhancements should maintain backward compatibility with:
- Existing plugin installations
- Current storage format (JSONB)
- Existing permission model

Breaking changes should use feature flags and migration periods.
