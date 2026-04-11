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
├── entities/         # Core entity interfaces (Message, Channel, Server, etc.)
├── events/           # Real-time event payloads (MessageNewEvent, etc.)
├── api/              # REST API request/response types
├── admin/            # Admin-specific types
├── agent.ts          # Agent/bot types
├── audio/            # Voice/audio types
├── components/       # UI component types (GenUI blocks)
├── effects/          # Visual effect types
├── feedback/         # Feedback system types
├── settings/         # Server/platform settings types
├── soundboard/       # Soundboard types
├── webhooks/         # Webhook types
└── navigator.ts      # Navigator types
```

## Ownership

- **Lead owns** this package — agents must NOT modify these files directly
- Types are created by the lead before agents implement features
- Route changes in gateway cause TypeScript errors in frontend — this is the primary safety mechanism
