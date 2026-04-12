# OpenClaw Commune Skills Handoff

This note captures the current skill-pack status for `openclaw-commune` so the Commune coding agent can fix the upstream source of truth without re-discovering the same gaps.

## Deployment Decision

- Install the Commune plugin normally.
- Load the plugin skill bundle from the installed extension `skills/` directory through OpenClaw `skills.load.extraDirs`.
- Expose `commune` and `commune-genui` to the default company agents through `agents.defaults.skills`.
- Keep `commune-setup` available for operator or setup-focused agents only until its guidance is corrected.

## Confirmed Valid

- `commune` correctly matches the current tool names `commune_upload_artifact`, `commune_list_artifacts`, `commune_trigger_effect`, and `commune_play_sound`.
- `commune` target formats `channel:<id>`, `dm:<userId>`, and `thread:<threadId>` match the plugin target parser.
- `commune-genui` matches the current component/block model and the plugin’s support for components, interactive actions, and block streaming.
- `channels.commune.serverPolicy`, `servers.*.requireMention`, `dm.policy`, `sessionMode`, and `forwardAuth` all exist in the current plugin config.

## Mismatches To Fix Upstream

1. `commune-setup` uses stale runtime requirements.
   - It still says OpenClaw `v2026.3.14+` and Node `18+`.
   - Current plugin and OpenClaw integration target newer versions.

2. `commune-setup` documents the wrong skill install path.
   - It suggests copying to `~/.openclaw/agents/<agent-name>/skills/`.
   - OpenClaw documents workspace `skills/`, workspace `.agents/skills`, `~/.agents/skills`, `~/.openclaw/skills`, and `skills.load.extraDirs` as the supported roots.

3. The plugin manifest does not register the shipped skill bundle.
   - `openclaw.plugin.json` lacks a `skills` entry even though the repo ships `skills/commune`, `skills/commune-genui`, and `skills/commune-setup`.

4. Artifact render URLs are wrong in the skill/tool docs and tool implementation.
   - The current documentation/tooling uses `/artifacts/<id>/render`.
   - Commune serves render pages under `/api/v1/artifacts/:id/render`.

5. `commune` under-documents the real action surface.
   - The plugin also supports `sendWithEffect`, `thread-create`, `thread-list`, and `thread-reply`.

6. `commune-setup` does not cover forward-auth for protected Commune deployments.
   - The plugin supports `channels.commune.forwardAuth` and the required `COMMUNE_FORWARD_AUTH_*` values.

7. `commune-setup` overstates the current voice status.
   - Voice remains stub-level in the plugin and should not be presented as broadly usable agent functionality yet.

## Concrete Files

- Skill pack: `openclaw-commune/skills`
- Plugin manifest: [openclaw.plugin.json](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune/openclaw.plugin.json:1)
- Plugin entry: [src/index.ts](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune/src/index.ts:1)
- Channel implementation: [src/channel.ts](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune/src/channel.ts:1)
- Forward-auth implementation: [src/forward-auth/index.ts](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune/src/forward-auth/index.ts:1)
- Artifact tool: [src/tools/commune-artifacts.ts](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw-commune/src/tools/commune-artifacts.ts:1)
- Commune artifact render route: [artifact-routes.ts](/Users/boris.wuensche/workspace/ai/private/better-chat/apps/gateway/src/modules/agents/artifact-routes.ts:170)
- OpenClaw skill docs: [skills.md](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw/docs/tools/skills.md:15), [skills-config.md](/Users/boris.wuensche/workspace/ai/private/better-chat/openclaw/docs/tools/skills-config.md:11)
