# OpenClaw Plugin Comparison Review

**Commune Plugin vs Discord Plugin & Core v2026.3.14 Compatibility**

Date: 2026-03-21
Status: Review (no implementation)

---

## 1. Executive Summary

This review compares the OpenClaw Commune channel plugin (`openclaw-commune/src/`, ~15 source files) against the OpenClaw Discord channel plugin (`openclaw/extensions/discord/src/`, 103+ files), which serves as the most mature reference implementation in the OpenClaw ecosystem. The goal is to identify feature gaps, unique strengths, SDK compatibility issues, and opportunities from the latest OpenClaw core (v2026.3.14).

The **Commune plugin** implements a clean adapter-pattern `ChannelPlugin` with solid coverage of core communication: config/accounts, outbound messaging, WebSocket gateway, inbound event normalization, GenUI streaming (REST + SSE/NDJSON), threading, reactions, and security policies. It also offers features **not found in Discord**: artifacts (HTML/Markdown/JSON), visual effects (10 types), soundboard audio, and SVG GenUI blocks.

The **Discord plugin** is significantly more mature, with full implementations of voice channels (STT, TTS, Opus audio), interactive components (buttons, selects, modals via Carbon framework), forum threads, polls, sticker/emoji management, webhook identities, execution approvals, and comprehensive mention handling. Its 103-file codebase includes extensive test coverage.

**SDK compatibility** is a concern: the Commune plugin uses local type stubs targeting SDK v2026.3.13, while the core is now at v2026.3.14. The stubs are missing 4+ adapter interfaces (`mentions`, `allowlist`, `resolver`, `execApprovals`) and limit `ChannelMessageActionName` to 8 of 55+ available actions.

**Overall maturity rating: 3.2 / 5 (Functional Beta)**. The Commune plugin is production-viable for basic messaging and its unique features, but needs SDK alignment and adapter coverage to reach parity with established channel plugins.

---

## 2. Feature Comparison Matrix

| Feature Area            | Discord                                                                        | Commune                                                                         | Gap Severity | Notes                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------- |
| Config / Accounts       | Multi-account, guild allowlist, per-channel rules, per-guild user lists        | Multi-account, server allowlist, per-channel rules, session modes               | **Low**      | Nearly equivalent. Commune adds `sessionMode` (channel/server/global).                         |
| Outbound (Text)         | 2000-char chunking, markdown tables, webhook identities                        | REST POST, 4000-char limit, no custom chunker                                   | **Medium**   | Commune lacks chunker function and webhook alternate identities.                               |
| Outbound (Media)        | Attachments, embeds, media galleries, spoilers                                 | File upload then send with `fileIds`                                            | **Medium**   | No embeds, galleries, or spoiler support in Commune.                                           |
| Gateway / Connection    | Discord.js/Carbon client, shard management, intent handling                    | Raw WebSocket with exponential backoff reconnect                                | **Low**      | Commune's simpler approach is appropriate for its API model.                                   |
| Inbound Normalization   | Monitor directory with multiple event types, command parsing                   | Single `normalizeWsEvent()` handling 7+ event types                             | **Low**      | Adequate for Commune's event model.                                                            |
| Streaming               | Block coalescing via SDK primitives                                            | REST 3-step + SSE/NDJSON dual modes                                             | **Low**      | Commune's SSE mode is actually more advanced.                                                  |
| GenUI / Components      | Buttons (5/row, 4 styles), selects (5 types), modals, containers, registry     | Streaming blocks (Text, Section, Actions, SVG, Card, Table, etc.), interactions | **Medium**   | Different models. Commune has richer block types; Discord has richer interactive widget types. |
| GenUI Interactions      | Button callbacks, select menus, modal submissions via Carbon                   | Button, select, text-input, checkbox, button-group, modal-submit                | **Low**      | Commune has broader interaction types. Recently enabled (commit 453c6e7).                      |
| Voice                   | Full: connect, STT, TTS, Opus, FFmpeg, waveforms, 48kHz stereo                 | Stub: WS join/leave only, `enableVoice: false` default                          | **Critical** | Commune voice is non-functional.                                                               |
| Reactions               | Add/remove, Unicode + custom emoji                                             | Add/remove via REST, reaction events inbound                                    | **Low**      | Basic parity achieved.                                                                         |
| Threads                 | Create, list, reply, forum threads, thread bindings (per-thread agent context) | Create, reply via REST                                                          | **Medium**   | Missing thread list, forum threads, thread bindings.                                           |
| Polls                   | Create, vote (10 options, 32-day duration)                                     | None                                                                            | **Medium**   | Not implemented.                                                                               |
| Stickers / Custom Emoji | Upload, send, animated, Lottie, media galleries                                | None                                                                            | **Low**      | Platform-specific Discord feature.                                                             |
| Artifacts               | None                                                                           | Full CRUD (HTML/Markdown/JSON/text), 2 agent tools                              | **N/A**      | Commune-unique feature.                                                                        |
| Visual Effects          | None                                                                           | 10 types via WebSocket, 5s cooldown, agent tool                                 | **N/A**      | Commune-unique feature.                                                                        |
| Soundboard              | None                                                                           | Play existing or upload+play, SSRF protection, 25MB limit                       | **N/A**      | Commune-unique feature.                                                                        |
| SVG Blocks              | None                                                                           | SVG block type in GenUI                                                         | **N/A**      | Commune-unique feature.                                                                        |
| Pairing                 | Full adapter with text-based pairing, prefix stripping                         | None                                                                            | **Medium**   | Missing `ChannelPairingAdapter`.                                                               |
| Setup Wizard            | Full `ChannelSetupAdapter`                                                     | None                                                                            | **Medium**   | No guided account setup experience.                                                            |
| Exec Approvals          | Full adapter with DM routes                                                    | None                                                                            | **Low**      | Advanced feature, not critical.                                                                |
| Allowlist               | Full with nested guild/channel overrides, name resolution                      | Basic server/channel allowlist via config                                       | **Medium**   | Missing name resolution and nested overrides.                                                  |
| Mentions                | Strip patterns, rewrite to platform format                                     | None (adapter not implemented)                                                  | **Medium**   | Missing `ChannelMentionsAdapter`.                                                              |
| Resolver                | Full target resolution (name to ID)                                            | None                                                                            | **Medium**   | Missing `ChannelResolverAdapter`.                                                              |
| Agent Tools             | Via runtime message actions                                                    | 4 custom tools (artifacts, list-artifacts, effects, audio)                      | **N/A**      | Different approaches; both valid.                                                              |
| Test Coverage           | 103 files with comprehensive unit/integration tests                            | No test files found                                                             | **High**     | Commune plugin lacks tests.                                                                    |

---

## 3. Configuration Comparison

### Discord Plugin

```jsonc
// ~/.openclaw/openclaw.json
{
  "channels": {
    "discord": {
      "accounts": {
        "default": { "token": "..." }, // or env: DISCORD_BOT_TOKEN
        "alt": { "token": "..." },
      },
      "groupPolicy": "allowlist", // "allowlist" | "open"
      "requireMention": true,
      "dm": {
        "policy": "open", // DM security
        "allowFrom": ["user-id-1"],
      },
      "mediaMaxMb": 8,
      "maxLinesPerMessage": 50,
      "session": { "dmScope": "main" }, // share DM session
    },
  },
}
```

**Discord Intents Required**: Message Content, Server Members, Presence
**Bot Permissions**: View Channels, Send Messages, Read History, Embed Links, Attach Files, Add Reactions

### Commune Plugin

```jsonc
// ~/.openclaw/openclaw.json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "token": "cmc_...", // or env: COMMUNE_BOT_TOKEN
          "baseUrl": "https://commune.example.com", // or env: COMMUNE_BASE_URL
          "enabled": true,
          "name": "My Bot",
        },
      },
      "serverPolicy": "allowlist", // "allowlist" | "open"
      "requireMention": true, // per-server override supported
      "dm": {
        "policy": "disabled", // "disabled"|"pairing"|"allowlist"|"open"
        "allowFrom": ["user-id-1"],
      },
      "sessionMode": "channel", // "channel"|"server"|"global"
    },
  },
  "plugins": {
    "entries": {
      "commune": {
        "config": {
          "baseUrl": "https://commune.example.com",
          "enableArtifacts": true,
          "enableEffects": true,
          "enableGenui": true,
          "enableVoice": false,
        },
      },
    },
  },
}
```

### Key Differences

| Aspect          | Discord                               | Commune                                                          |
| --------------- | ------------------------------------- | ---------------------------------------------------------------- |
| Token format    | Bot token string                      | `cmc_...` prefixed token                                         |
| Base URL        | Fixed (Discord API)                   | Configurable per account                                         |
| Feature toggles | None (all features always on)         | `enableArtifacts`, `enableEffects`, `enableGenui`, `enableVoice` |
| Session scope   | `dmScope: "main"` only                | `sessionMode`: channel/server/global                             |
| Media limit     | Configurable `mediaMaxMb` (default 8) | Not configurable (server-enforced)                               |
| Line limit      | `maxLinesPerMessage` configurable     | Not configurable                                                 |

---

## 4. GenUI Comparison

### Discord: Carbon Component Framework

**Implementation**: `components.ts` (1,177 lines) + `components-registry.ts` + `send.components.ts`

**Component Types**:

- Buttons: up to 5 per row, styles: primary/secondary/success/danger/link
- Select menus: string, user, role, mentionable, channel
- Modals (forms): text inputs, checkboxes, radio groups, dropdowns
- Section layouts with text and accessories
- Separators and media galleries
- File attachments in components via `attachment://` prefix

**Interaction Model**:

- Custom IDs (`AGENT_BUTTON_KEY`, `AGENT_SELECT_KEY`)
- Per-component user allowlists
- Reusable components with expiry
- Interactions routed back as normal messages via `agent-components.ts`

**Delivery**: Sent as Discord API message components (ActionRow > Button/Select/etc.)

### Commune: Streaming GenUI Blocks

**Implementation**: `streaming.ts` + gateway `component-validation.ts` + types `packages/types/src/components/`

**Block Types** (richer than Discord):

- Text, Section, Actions
- Buttons, Selects, Text Inputs
- Media Gallery, Separator, Code
- Table, Card, List, Progress, Alert
- BadgeGroup, Accordion, **SVG**

**Interaction Model**:

- 6 interaction kinds: `button`, `select`, `text-input`, `checkbox`, `button-group`, `modal-submit`
- Each includes `action` (alphanumeric + hyphens, max 100 chars), optional `values[]`, optional `fields{}`
- Component interactions always set `mentionsAgent: true` (bypass mention gating)
- Interactions normalized via `extractComponentInteraction()` in `inbound.ts`

**Streaming Modes**:

- **REST**: 3-step POST flow (start stream -> push chunks -> end with components)
- **SSE/NDJSON**: Single streaming request with TransformStream (more efficient)

### Assessment

Commune's GenUI is **architecturally more flexible** with richer block types and streaming delivery. Discord's GenUI is **more mature for interactive widgets** (modals, multi-type selects). The Commune plugin's recent addition of component interactions (commit 453c6e7) closes a significant gap.

**Missing in Commune**: Component registry/lifecycle management, reusable components with expiry, per-component user allowlists.
**Missing in Discord**: SVG blocks, streaming delivery, table/card/list/progress/alert/accordion blocks.

---

## 5. Voice Comparison

### Discord: Full Implementation

**Files**: `voice/manager.ts` (368 lines), `voice/manager.runtime.ts`, `voice/sdk-runtime.ts`, `voice/command.ts`, `voice-message.ts` (368 lines)

**Capabilities**:

- Voice channel connection and session management
- Real-time speech-to-text transcription
- Text-to-speech playback
- Voice message sending (OGG/Opus format)
- 48kHz stereo 16-bit audio processing
- Silence detection (1 second minimum)
- Waveform generation (256 base64-encoded samples)
- FFmpeg integration for audio format conversion

**Dependencies**: `@discordjs/voice`, `opusscript`

### Commune: Stub Only

**File**: `voice.ts` (~20 lines)

**Capabilities**:

- WebSocket `voice:join` and `voice:leave` messages
- `enableVoice: false` by default
- No audio processing, no STT/TTS, no media pipeline

### Assessment

Voice is a **critical gap**. The Discord plugin has a full voice pipeline while Commune has only connection stubs. However, Commune's backend uses LiveKit for voice/video/screen share, so the infrastructure exists — the OpenClaw plugin simply hasn't wired into it.

**Recommendation**: This requires Commune backend API support for bot audio streams. The `commune_play_sound` tool (soundboard) demonstrates the plugin can trigger audio — extending this to real-time voice would require LiveKit bot token integration.

---

## 6. File Attachments & Media

### Discord

- **Send**: Attachments in message payload, multi-file support
- **Components**: File attachments via `attachment://` prefix
- **Rich**: Media galleries with descriptions and spoiler tags
- **Embeds**: Full Discord embed objects (title, description, fields, images, author, footer, color)
- **Size**: Configurable `mediaMaxMb` (default 8MB)
- **Formats**: All Discord-supported formats

### Commune

- **Upload**: `POST /api/v1/channels/{id}/files` returns `fileIds`
- **Send**: Include `fileIds` array in message payload
- **Inbound**: Attachments include id, filename, contentType, size, url
- **No embeds, no galleries, no spoiler support**

### Assessment

Gap severity: **Medium**. Basic file send/receive works. Missing embeds and galleries reduce rich content capabilities. The Commune platform supports these features (the web client renders them) — the plugin just doesn't construct them.

---

## 7. Artifacts & Rich Content (Commune-Unique)

### Artifacts System

Commune's artifact system has **no Discord equivalent**. It provides persistent, searchable rich content documents.

**Agent Tools**:

1. **`commune_upload_artifact`**
   - Creates HTML/Markdown/JSON/text artifacts
   - Params: `target`, `title`, `content`, `contentType`, `summary`
   - Validation: title 1-255 chars, content max 5MB
   - Artifacts are persisted and rendered in Commune's artifact viewer

2. **`commune_list_artifacts`**
   - Search and list artifacts (channel or server-scoped)
   - Full-text search on title/summary
   - Requires `VIEW_ARTIFACTS` permission
   - Params: `serverId`, `channelId`, `search`, `type`, `limit`

### Assessment

This is a **key differentiator** for the Commune plugin. While Discord can only send ephemeral embeds and file attachments, Commune artifacts are persistent, searchable, and rendered with proper viewers. This makes the Commune plugin especially strong for code generation, documentation, and data visualization use cases.

---

## 8. Visual Effects & Soundboard (Commune-Unique)

### Visual Effects

**Tool**: `commune_trigger_effect`
**Effects**: Fireworks, Confetti, Hearts, Sparkles, Thumbs Up, Spaghetti Monster, Whale & Petunias, Time to Pause, Sparta, City That Never Sleeps
**Delivery**: WebSocket `effect:trigger` event
**Rate Limit**: 1 per 5 seconds per account
**Scope**: Server-wide or channel-specific

### Soundboard

**Tool**: `commune_play_sound`
**Modes**:

- Play existing soundboard sound by `soundId`
- Upload new sound from URL (with SSRF + size validation)
  **Security**:
- Content-Type validation: `audio/*` only
- Size limit: 25MB with streaming byte counter
- URL validation: blocks RFC-1918, loopback, link-local, non-http(s)
  **Delivery**: WebSocket `sound:play` event

### Assessment

These features give the Commune plugin a **unique interactive personality** that Discord cannot match. Visual effects and soundboard add engagement dimensions beyond text/component interaction.

---

## 9. Threading & Reactions

### Threading

| Capability                                 | Discord | Commune |
| ------------------------------------------ | ------- | ------- |
| Create thread                              | Yes     | Yes     |
| Reply to thread                            | Yes     | Yes     |
| List threads                               | Yes     | No      |
| Forum thread auto-creation                 | Yes     | No      |
| Thread bindings (per-thread agent context) | Yes     | No      |
| Thread pinning                             | Yes     | No      |

**Gap**: Medium. Basic threading works, but missing list/forum/bindings.

### Reactions

| Capability              | Discord | Commune           |
| ----------------------- | ------- | ----------------- |
| Add reaction            | Yes     | Yes               |
| Remove reaction         | Yes     | Yes               |
| Fetch reactions         | Yes     | No                |
| Custom emoji            | Yes     | No (Unicode only) |
| Inbound reaction events | Yes     | Yes               |

**Gap**: Low. Core reaction functionality is equivalent.

---

## 10. SDK Compatibility Analysis

### Current State

The Commune plugin uses **local type stubs** at `openclaw-commune/src/types/plugin-sdk.ts` (~658 lines) that mirror SDK **v2026.3.13**. It does **not** import from `openclaw/plugin-sdk/*` like the Discord plugin does.

### Missing Adapter Interfaces (in stubs vs real SDK)

| Adapter                      | In Discord | In Commune Stubs | Impact                                   |
| ---------------------------- | ---------- | ---------------- | ---------------------------------------- |
| `ChannelMentionsAdapter`     | Yes        | No               | Cannot strip/rewrite mention patterns    |
| `ChannelAllowlistAdapter`    | Yes        | No               | Limited to basic config-based allowlists |
| `ChannelResolverAdapter`     | Yes        | No               | Cannot resolve target names to IDs       |
| `ChannelExecApprovalAdapter` | Yes        | No               | Cannot support approval workflows        |
| `ChannelPairingAdapter`      | Yes        | No               | Cannot pair via text message flow        |
| `ChannelSetupAdapter`        | Yes        | No               | No guided setup experience               |
| `ChannelHeartbeatAdapter`    | Yes        | No               | No keepalive mechanism                   |
| `ChannelCommandAdapter`      | Yes        | No               | Cannot handle slash commands             |

### Limited Action Names

The Commune stubs define `ChannelMessageActionName` with only **8 actions**:
`send`, `reply`, `react`, `edit`, `delete`, `pin`, `unpin`, `thread-reply`

The core SDK supports **55+ actions** including: `broadcast`, `sendWithEffect`, `reactions`, `unsend`, `poll`, `poll-vote`, `sendAttachment`, `download-file`, `thread-create`, `thread-list`, `sticker`, `sticker-search`, `sticker-upload`, `emoji-list`, `emoji-upload`, `channel-info`, `channel-list`, `channel-create`, `channel-edit`, `channel-delete`, `channel-move`, `role-info`, `role-add`, `role-remove`, `member-info`, `timeout`, `kick`, `ban`, and more.

### SDK Helper Functions Not Used

Discord imports ~15 SDK helper modules. Commune reimplements from scratch:

| SDK Module                                   | Discord Uses | Commune         |
| -------------------------------------------- | ------------ | --------------- |
| `openclaw/plugin-sdk/channel-config-helpers` | Yes          | Reimplemented   |
| `openclaw/plugin-sdk/channel-pairing`        | Yes          | Not implemented |
| `openclaw/plugin-sdk/channel-policy`         | Yes          | Reimplemented   |
| `openclaw/plugin-sdk/reply-runtime`          | Yes          | Reimplemented   |
| `openclaw/plugin-sdk/infra-runtime`          | Yes          | Reimplemented   |
| `openclaw/plugin-sdk/agent-runtime`          | Yes          | Not used        |
| `openclaw/plugin-sdk/routing`                | Yes          | Not used        |

### Version Drift Risk

The Commune stubs target v2026.3.13. The core is at v2026.3.14. Changes in .14 likely include:

- Plugin-owned channel runtime seams
- Streaming block coalescing improvements
- Reasoning blocks (`isReasoning` in ReplyPayload)
- Configured bindings for multi-conversation routing
- Unified message tool discovery (`describeMessageTool`)
- Execution approval workflows
- Voice messages with `audioAsVoice` flag
- Effect actions (`sendWithEffect`)

### Recommendation

**Short-term**: Bump stubs to v2026.3.14 and add missing adapter interfaces.
**Long-term**: Migrate from local stubs to actual `openclaw/plugin-sdk/*` imports when integrating into the OpenClaw monorepo.

---

## 11. Commune-Unique Features (Not in Discord)

| Feature                  | Implementation                                                   | Files                                                                           | Value                                   |
| ------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| **Artifacts**            | Full CRUD, 2 agent tools, persistent searchable content          | `artifacts.ts`, `tools/commune-artifacts.ts`, `tools/commune-list-artifacts.ts` | High — enables code gen, docs, data viz |
| **Visual Effects**       | 10 types, WS delivery, 5s cooldown                               | `effects.ts`, `tools/commune-effects.ts`                                        | Medium — engagement/personality         |
| **Soundboard**           | Play/upload audio, SSRF protection                               | `tools/commune-audio.ts`                                                        | Medium — interactive audio              |
| **SVG Blocks**           | In GenUI component type system                                   | Via streaming GenUI blocks                                                      | Medium — rich data visualization        |
| **SSE/NDJSON Streaming** | Dual-mode with TransformStream                                   | `streaming.ts`                                                                  | High — more efficient than REST-only    |
| **Session Modes**        | channel/server/global scope                                      | `config.ts`, `inbound.ts`                                                       | Medium — flexible context management    |
| **6 Interaction Types**  | button, select, text-input, checkbox, button-group, modal-submit | `inbound.ts`                                                                    | High — richer than Discord's 3 types    |
| **Feature Toggles**      | Enable/disable artifacts, effects, genui, voice                  | `config.ts`                                                                     | Low — nice operational control          |

---

## 12. Gap Analysis

### Critical

| Gap               | Description                                                                 | Impact                                          | Effort                                                                          |
| ----------------- | --------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------- |
| **Voice**         | Only WS join/leave stubs. No audio processing, STT, TTS, or media pipeline. | Cannot participate in voice channels.           | High — requires LiveKit bot token integration and audio pipeline.               |
| **Test Coverage** | No test files found in `openclaw-commune/`.                                 | Cannot verify correctness or catch regressions. | Medium — need unit tests for inbound normalization, outbound, streaming, tools. |

### High Priority

| Gap                  | Description                                               | Impact                                                 |
| -------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| **SDK Type Stubs**   | Local stubs at v2026.3.13, missing 8+ adapter interfaces. | Risk of runtime incompatibility, missing features.     |
| **Mentions Adapter** | No `ChannelMentionsAdapter`.                              | Cannot strip or rewrite @mention patterns in messages. |
| **Pairing Adapter**  | No `ChannelPairingAdapter`.                               | Users cannot pair with agent via DM text flow.         |
| **Setup Adapter**    | No `ChannelSetupAdapter`.                                 | No guided first-run configuration experience.          |

### Medium Priority

| Gap                           | Description                                                                                                                 | Impact                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Thread List**               | ~~Cannot list threads in a channel.~~ **RESOLVED** — `thread-list` action added.                                            | ~~Limited thread discovery for agents.~~     |
| **Polls**                     | No poll creation or voting.                                                                                                 | Cannot run polls/surveys.                    |
| **Embeds**                    | No embed/rich-format support for outbound messages.                                                                         | Less visually rich messages.                 |
| **Text Chunker**              | 4000-char limit but no chunker function.                                                                                    | Long messages may not split gracefully.      |
| **Resolver Adapter**          | Cannot resolve target IDs to display names.                                                                                 | Agent cannot look up users/channels by name. |
| **Allowlist Name Resolution** | Cannot resolve user IDs to display names for allowlist management.                                                          | Admin UX limitation.                         |
| **Action Coverage**           | ~~Only 8~~ Now 12 of 55+ core actions implemented. Added: `sendWithEffect`, `thread-create`, `thread-list`, `thread-reply`. | Some platform capabilities still unexposed.  |

### Low Priority

| Gap                      | Description                                           | Impact                             |
| ------------------------ | ----------------------------------------------------- | ---------------------------------- |
| Stickers / Custom Emoji  | Platform-specific Discord feature.                    | Not applicable to Commune.         |
| Webhook Identities       | No alternate identity sending.                        | Minor UX limitation.               |
| Forum Threads            | No forum/media thread types.                          | Commune may not have this concept. |
| Exec Approvals           | No approval workflow adapter.                         | Advanced feature, low demand.      |
| Channel Permission Audit | No audit adapter.                                     | Diagnostics only.                  |
| Cross-Context Components | Cannot render forwarded messages from other contexts. | Edge case.                         |

---

## 13. Core v2026.3.14 Opportunities

| Feature                            | Description                                                                 | Commune Benefit                                                                                                                                                             | Effort  |
| ---------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **`audioAsVoice`**                 | New `ReplyPayload` flag for voice message delivery.                         | **NOT IMPLEMENTABLE** — Commune gateway messages API has no voice message type. Would require gateway-side changes first.                                                   | Blocked |
| **`sendWithEffect`**               | Core action for effect-augmented messages.                                  | **IMPLEMENTED** — Wired as `sendWithEffect` action: sends message via REST + triggers visual effect via WebSocket. Best-effort effect (send succeeds even if effect fails). | Done    |
| **Streaming Block Coalescing**     | Configurable `blockStreamingCoalesceDefaults` with `minChars`/`idleMs`.     | **VERIFIED** — Already declared with `{ minChars: 1500, idleMs: 1000 }`, matches v2026.3.14 `ChannelStreamingAdapter` interface exactly.                                    | Done    |
| **Reasoning Blocks**               | `isReasoning` flag in ReplyPayload.                                         | Commune's streaming could surface agent reasoning/thinking blocks in GenUI.                                                                                                 | Medium  |
| **Configured Bindings**            | Per-channel/thread agent bindings with priority matching.                   | Commune has `requireMention` per-server; could add per-channel agent binding for multi-agent scenarios.                                                                     | Medium  |
| **Unified Message Tool Discovery** | `describeMessageTool` pattern for action/capability/schema.                 | Commune should implement this in the actions adapter for better SDK integration.                                                                                            | Medium  |
| **Plugin-Owned Channel Runtime**   | Seams for plugins to own reply dispatch, routing, session, media, commands. | Could simplify Commune's gateway/runtime architecture.                                                                                                                      | High    |
| **Execution Approval Workflows**   | Channel-specific approval routing and payload building.                     | Could support secure tool execution approval flows.                                                                                                                         | High    |

---

## 14. Maturity Ratings

| Feature Area          | Rating    | Notes                                                                                                                                                                                  |
| --------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Config & Accounts     | 4/5       | Solid multi-account, policy checks, env fallback, feature toggles.                                                                                                                     |
| Outbound (Text)       | 3/5       | Works but lacks chunker, webhooks, embeds.                                                                                                                                             |
| Outbound (Media)      | 3/5       | Upload+send works but no galleries/spoilers.                                                                                                                                           |
| Gateway / Connection  | 4/5       | Clean reconnect logic, auth failure detection, exponential backoff.                                                                                                                    |
| Inbound Normalization | 4/5       | Handles 7+ event types including component interactions.                                                                                                                               |
| Streaming             | 4/5       | Dual REST/SSE modes, GenUI support, well-engineered.                                                                                                                                   |
| GenUI Blocks          | 4/5       | Rich block types, SSE streaming, 6 interaction types.                                                                                                                                  |
| Threading             | 3/5       | Create/reply/list implemented. No forum threads or bindings.                                                                                                                           |
| Reactions             | 4/5       | Add/remove via REST, reaction events inbound.                                                                                                                                          |
| Artifacts             | 5/5       | Complete CRUD, agent tools, validation. Unique strength.                                                                                                                               |
| Visual Effects        | 4/5       | 10 types, cooldown, agent tool.                                                                                                                                                        |
| Soundboard            | 4/5       | Upload+play, SSRF protection, size validation.                                                                                                                                         |
| Voice                 | 1/5       | Stub only.                                                                                                                                                                             |
| Security              | 3/5       | DM policy, server policy, SSRF protection. Missing pairing/setup.                                                                                                                      |
| SDK Compliance        | 2.5/5     | Local stubs bumped to v2026.3.14 types, expanded action names. Still missing 8+ adapter interfaces.                                                                                    |
| Agent Tools           | 4/5       | 4 well-structured tools with TypeBox schemas.                                                                                                                                          |
| ACP Bindings          | 3/5       | Binding resolution, session key routing, mention bypass. Runtime lifecycle managed by core.                                                                                            |
| Test Coverage         | 3/5       | Unit tests for config, inbound, outbound, streaming, ACP (82 tests across 5 files).                                                                                                    |
| **Overall**           | **3.6/5** | **Functional beta. Strong in unique areas. Recent additions: ACP binding support, sendWithEffect, thread-list, expanded actions/capabilities, SDK v2026.3.14 type stubs, unit tests.** |

---

## 15. Recommendations & Roadmap

### Phase 1: SDK Alignment (Priority: Critical)

1. **Bump type stubs to v2026.3.14** — add missing adapter interfaces: `ChannelMentionsAdapter`, `ChannelAllowlistAdapter`, `ChannelResolverAdapter`, `ChannelExecApprovalAdapter`, `ChannelPairingAdapter`, `ChannelSetupAdapter`, `ChannelHeartbeatAdapter`, `ChannelCommandAdapter`
2. **Expand `ChannelMessageActionName`** — add at minimum: `broadcast`, `sendWithEffect`, `reactions`, `unsend`, `sendAttachment`, `download-file`, `thread-create`, `thread-list`, `channel-info`, `channel-list`
3. **Evaluate SDK import migration** — weigh standalone compilation vs. monorepo integration

### Phase 2: Testing & Quality (Priority: Critical)

1. **Add unit tests** for: `inbound.ts` (event normalization, policy filtering), `outbound.ts` (message sending), `streaming.ts` (both modes), all 4 agent tools
2. **Add integration tests** against a running Commune instance (follow gateway test pattern)
3. **Target**: >80% coverage on core modules

### Phase 3: Missing Adapters (Priority: High)

1. **`ChannelMentionsAdapter`** — define Commune's mention strip/rewrite patterns
2. **`ChannelSetupAdapter`** — guided account configuration wizard
3. **`ChannelPairingAdapter`** — DM pairing flow for agent discovery
4. **Thread list** — add `GET /api/v1/channels/{id}/threads` support
5. **Text chunker** — implement message splitting for content > 4000 chars

### Phase 4: Core v2026.3.14 Integration (Priority: Medium)

1. Wire `audioAsVoice` for voice message delivery
2. Implement `sendWithEffect` action to integrate visual effects into standard flow
3. Add `describeMessageTool` / `extractToolSend` to actions adapter
4. Support reasoning blocks in streaming output
5. Implement configured bindings for per-channel agent binding

### Phase 5: Feature Parity (Priority: Low)

1. **Polls** — if Commune platform adds poll support
2. **Voice** — requires LiveKit bot token integration (high effort)
3. **Embeds / rich outbound** — structured message formatting
4. **Cross-context components** — for message forwarding scenarios
5. **Execution approval workflows**

---

## Appendix A: File Inventory

### Discord Plugin (`openclaw/extensions/discord/src/`)

| Category   | Key Files                                                                                                                                                                              | Lines        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Core       | `channel.ts`, `channel.setup.ts`, `channel.runtime.ts`, `runtime.ts`                                                                                                                   | ~1,200       |
| Components | `components.ts`, `components-registry.ts`, `send.components.ts`, `shared-interactive.ts`                                                                                               | ~1,600       |
| Send       | `send.outbound.ts`, `send.shared.ts`, `send.messages.ts`, `send.reactions.ts`, `send.guild.ts`, `send.emojis-stickers.ts`, `send.permissions.ts`, `send.channels.ts`, `send.typing.ts` | ~2,000       |
| Monitor    | `monitor.ts`, `monitor/message-handler.ts`, `monitor/agent-components.ts`, `monitor/listeners.ts`, `monitor/commands.ts`, `monitor/thread-bindings.*.ts`                               | ~2,000+      |
| Voice      | `voice/manager.ts`, `voice/manager.runtime.ts`, `voice/sdk-runtime.ts`, `voice/command.ts`, `voice-message.ts`                                                                         | ~800         |
| Config     | `config-schema.ts`, `token.ts`, `accounts.ts`, `probe.ts`                                                                                                                              | ~400         |
| Tests      | 15+ test files                                                                                                                                                                         | ~4,000+      |
| **Total**  | **103+ files**                                                                                                                                                                         | **~12,000+** |

### Commune Plugin (`openclaw-commune/src/`)

| Category  | Key Files                                                                                                             | Lines      |
| --------- | --------------------------------------------------------------------------------------------------------------------- | ---------- |
| Core      | `index.ts`, `channel.ts`, `config.ts`, `runtime.ts`                                                                   | ~600       |
| Gateway   | `gateway.ts`, `inbound.ts`                                                                                            | ~400       |
| Messaging | `outbound.ts`, `streaming.ts`, `threading.ts`, `actions.ts`                                                           | ~500       |
| Features  | `artifacts.ts`, `effects.ts`, `voice.ts`                                                                              | ~200       |
| Tools     | `tools/commune-artifacts.ts`, `tools/commune-list-artifacts.ts`, `tools/commune-effects.ts`, `tools/commune-audio.ts` | ~400       |
| Types     | `types/plugin-sdk.ts`                                                                                                 | ~658       |
| Other     | `directory.ts`                                                                                                        | ~100       |
| **Total** | **~15 files**                                                                                                         | **~2,800** |

---

## Appendix B: Adapter Slot Coverage

| ChannelPlugin Adapter | Discord     | Commune        | Notes                    |
| --------------------- | ----------- | -------------- | ------------------------ |
| `id`                  | `discord`   | `commune`      | Required                 |
| `meta`                | Yes         | Yes            | Required                 |
| `capabilities`        | Yes         | Yes            | Required                 |
| `defaults`            | Yes         | Yes            | Queue debounce           |
| `reload`              | Yes         | No             | Config hot-reload        |
| `setupWizard`         | Yes         | No             |                          |
| `config`              | Yes         | Yes            | Required                 |
| `configSchema`        | Yes         | No             |                          |
| `setup`               | Yes         | No             |                          |
| `pairing`             | Yes         | No             |                          |
| `security`            | Yes         | Yes            | DM policy                |
| `groups`              | Yes         | Yes            | Server policy            |
| `mentions`            | Yes         | No             |                          |
| `outbound`            | Yes         | Yes            | Send text/media          |
| `status`              | Yes         | Yes            | Account snapshots        |
| `gateway`             | Yes         | Yes            | WebSocket lifecycle      |
| `auth`                | Yes         | No             |                          |
| `elevated`            | Yes         | No             |                          |
| `commands`            | Yes         | No             |                          |
| `lifecycle`           | Yes         | No             |                          |
| `execApprovals`       | Yes         | No             |                          |
| `allowlist`           | Yes         | No             |                          |
| `bindings`            | Yes         | No             |                          |
| `streaming`           | Yes         | Yes            | Block coalescing         |
| `threading`           | Yes         | Yes            | Create/reply             |
| `messaging`           | Yes         | Yes            | Target normalization     |
| `agentPrompt`         | Yes         | Yes            | Agent hints              |
| `directory`           | Yes         | Yes            | Peer/group listing       |
| `resolver`            | No          | No             | Neither implements       |
| `actions`             | Yes         | Yes            | Message actions          |
| `heartbeat`           | Yes         | No             |                          |
| `agentTools`          | Via actions | 4 custom tools | Different approach       |
| **Coverage**          | **28/30**   | **14/30**      | **47% adapter coverage** |
