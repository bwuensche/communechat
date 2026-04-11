# Shared Types (packages/types)

Shared TypeScript type definitions used across all services and apps.

## Conventions

- All public types exported from `src/index.ts` (barrel export)
- Prefer `interface` for objects, `type` for unions
- Use `unknown` over `any`
- Suffix event payloads with `Event` (e.g., `MessageNewEvent`)
- Include `mentionsUserIds` and `mentionsEveryone` on message events

## Structure

```
src/
├── index.ts          # Barrel export (must re-export all public types)
├── messages.ts       # Message-related types
├── channels.ts       # Channel types
├── servers.ts        # Server types
└── ...               # Domain-specific type files
```

## Ownership

- **Lead owns** this package — agents must NOT modify these files directly
- Types are created by the lead before agents implement features
- Route changes in gateway cause TypeScript errors in frontend — this is the primary safety mechanism
