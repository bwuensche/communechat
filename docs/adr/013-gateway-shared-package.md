# ADR-013: Gateway-Shared Platform Package

## Status

Accepted

## Context

F055 (Admin App Extraction) splits admin functionality into standalone apps (`apps/admin`, `apps/admin-gateway`) deployed behind a VPN, separate from the public-facing gateway. Both gateways require identical security-critical platform code: JWT verification, CSRF protection, rate limiting, auth gate, cookie handling, and security headers.

Three approaches were considered for sharing this code:

- **(A) Shared package** — extract common platform code into `packages/gateway-shared`
- **(B) Duplicate code** — copy platform files into each gateway app
- **(C) Cross-app imports** — have `apps/admin-gateway` import directly from `apps/gateway/src/platform/`

## Decision

Create `packages/gateway-shared` as a workspace package containing security-critical platform code shared between `apps/gateway` and `apps/admin-gateway`.

The package includes:

- JWT verification and token handling
- CSRF token generation and validation
- Rate limiting middleware
- Auth gate middleware
- Cookie configuration
- Security headers middleware
- Common route helpers and data helpers

Each gateway app imports from `@commune/gateway-shared` and can extend or compose these primitives for its specific needs (e.g., admin-gateway adds VPN-only restrictions, global admin role checks).

## Consequences

### Positive

- **Single source of truth**: Security-critical code lives in one place. A fix to JWT verification or CSRF protection automatically applies to both gateways.
- **No drift risk**: Duplicated auth code is a common source of security vulnerabilities when one copy gets patched but the other does not.
- **Clean dependency graph**: Both gateway apps depend on the shared package without circular dependencies.

### Negative

- **New package to maintain**: Changes to `packages/gateway-shared` affect both gateways and require running both test suites.
- **Coupling**: Breaking changes in shared code require coordinated updates across both gateway apps.

### Neutral

- **Deployment**: Both gateways must be redeployed when shared platform code changes, but security fixes should propagate to all consumers anyway.

## Alternatives Considered

### Alternative 1: Duplicate Code (B)

- **Pros**: No cross-package dependency, each gateway is fully self-contained
- **Cons**: High drift risk for security-critical code; a JWT or CSRF bug fix must be applied in two places
- **Why rejected**: Security code duplication is an unacceptable risk. Auth bypass bugs from forgotten patches are a well-known failure mode.

### Alternative 2: Cross-App Imports (C)

- **Pros**: No new package, reuses existing code directly
- **Cons**: Creates a dependency from `apps/admin-gateway` to `apps/gateway` internals, making the public gateway a de facto library. Circular dependency risk if the relationship ever reverses.
- **Why rejected**: Violates the principle that apps should not import from each other's `src/` directories.

## References

- [F055 Admin App Extraction](../features/f055-admin-app-extraction.md)
- [Architecture Overview](../architecture/OVERVIEW.md)
- [ADR-005: Chat Service Extraction](005-chat-service-extraction.md) (similar separation pattern)
