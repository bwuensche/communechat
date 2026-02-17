# Data Model

Entity definitions and relationships for Commune.

> **Split structure**: Each domain's full schema lives in its own file under [`data-model/`](data-model/).
> Bare references to `DATA_MODEL.md` still reach this index. For specific tables, follow the domain links below.

## Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│    User     │───────│   Member    │───────│   Server    │
│             │  1:N  │ (join table)│  N:1  │             │
│ - id        │       │ - joinedAt  │       │ - id        │
│ - email     │       │ - nickname  │       │ - name      │
│ - username  │       │             │       │ - ownerId   │
│ - password  │       └──────┬──────┘       └──────┬──────┘
│ - avatar    │              │                     │
└─────────────┘              │ N:M                 │ 1:N
                             ▼                     ▼
                      ┌─────────────┐       ┌─────────────┐
                      │    Role     │       │  Category   │
                      │             │       │             │
                      │ - id        │       │ - id        │
                      │ - name      │       │ - name      │
                      │ - color     │       │ - position  │
                      │ - perms     │       │             │
                      └─────────────┘       └──────┬──────┘
                                                   │ 1:N
                                                   ▼
                                            ┌─────────────┐
                                            │   Channel   │
                                            │             │
                                            │ - id        │
                                            │ - name      │
                                            │ - type      │
                                            │ - position  │
                                            └──────┬──────┘
                                                   │ 1:N
                           ┌───────────────────────┼───────────────────────┐
                           ▼                       ▼                       ▼
                    ┌─────────────┐         ┌─────────────┐         ┌─────────────┐
                    │   Message   │         │   Thread    │         │ VoiceState  │
                    │             │         │             │         │             │
                    │ - id        │    ◄────│ - messageId │         │ - muted     │
                    │ - content   │         │ - id        │         │ - deafened  │
                    │ - authorId  │         │             │         │ - streaming │
                    │ - createdAt │         └─────────────┘         └─────────────┘
                    └─────────────┘
```

## Domain Files

| Domain          | Tables                                                                                                 | Description                                         | File                                        |
| --------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------- |
| Core            | users, servers, members, roles, member_roles, invites, categories, channels                            | Foundation entities and relationships               | [core.md](data-model/core.md)               |
| Messaging       | messages, threads, reactions, read_state, files                                                        | Chat messages, threads, reactions, file attachments | [messaging.md](data-model/messaging.md)     |
| Direct Messages | dm_conversations, dm_participants, dm_messages, dm_message_reactions                                   | Private 1:1 and group DMs                           | [dm.md](data-model/dm.md)                   |
| Admin           | audit_logs, global_admins, user_suspensions, global_activity_logs, user_login_history                  | Platform administration and auditing                | [admin.md](data-model/admin.md)             |
| Plugins         | plugins, installed_plugins, plugin_storage, plugin_commands                                            | Extension system persistence                        | [plugins.md](data-model/plugins.md)         |
| Bots & Agents   | bots, bot_invocations, agent_memory, api_tokens, activity_events, artifacts                            | Bot framework and native agent integration          | [bots-agents.md](data-model/bots-agents.md) |
| Games           | game_maps, game_sessions, game_session_players, game_player_stats, server_sounds, user_sound_favorites | Bomberman, Settlers, soundboard                     | [games.md](data-model/games.md)             |
| Redis           | presence, voice state, typing, rate limits, sessions                                                   | In-memory data structures                           | [redis.md](data-model/redis.md)             |
| Permissions     | permission bits, defaults                                                                              | Bitfield permission system                          | [permissions.md](data-model/permissions.md) |
