# ADR-001: Monorepo Structure

## Status

Accepted

## Context

Commune consists of multiple components:

- Web frontend (React)
- API Gateway (TypeScript)
- Multiple services (Chat, Media, Plugins, Bots)
- Shared packages (types, utils, db)

We need to decide how to organize the codebase: monorepo vs multi-repo.

## Decision

Use a **monorepo** with Turborepo for build orchestration and pnpm workspaces for package management.

```
commune/
├── packages/        # Shared code
│   ├── types/
│   ├── utils/
│   └── db/
├── apps/            # Deployable applications
│   ├── web/
│   └── gateway/
└── services/        # Backend services
    ├── chat/
    ├── media/
    ├── plugins/
    └── bots/
```

## Consequences

### Positive

- **Shared types**: TypeScript types are defined once, used everywhere
- **Atomic changes**: Cross-cutting changes can be made in a single PR
- **Unified tooling**: One set of linting, testing, CI configuration
- **Simplified local development**: All code available, easy to debug across boundaries

### Negative

- **Build complexity**: Need Turborepo to manage build order and caching
- **Larger checkout**: Developers get entire codebase (mitigated by sparse checkout if needed)
- **CI time**: Need careful caching strategy to avoid rebuilding everything

### Neutral

- Deployment still independent per service (containerized)

## Alternatives Considered

### Multi-repo

- Pros: Clear boundaries, independent versioning, smaller repos
- Cons: Shared code becomes a coordination problem, type drift, slower cross-cutting changes
- Why rejected: For a new project, monorepo benefits outweigh drawbacks

### Nx instead of Turborepo

- Pros: More features (generators, affected commands)
- Cons: Heavier, more complex configuration
- Why rejected: Turborepo is simpler and sufficient for our needs

## References

- [Turborepo Documentation](https://turbo.build/repo)
- [pnpm Workspaces](https://pnpm.io/workspaces)
