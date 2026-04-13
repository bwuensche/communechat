# OpenClaw Commune Skills — Handoff to Production Infrastructure

All 7 mismatches from `openclaw-commune-skills-handoff.md` have been resolved. The skill pack now matches the plugin implementation. This note covers what changed, what was verified, and what the infra agent needs to know for deployment.

## Summary of Changes

### Code fixes (runtime behavior)

| #   | File                                    | Change                                                                                                                                                                                                                                            |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/tools/commune-artifacts.ts:14,113` | Artifact render URL now uses `buildUrl()` from `runtime.ts` instead of hardcoded path. Produces `/api/v1/artifacts/:id/render` (was `/artifacts/:id/render`). Also gains trailing-slash normalization and SSRF validation from the shared helper. |
| 2   | `src/runtime.ts:116`                    | `buildUrl` exported so URL construction is reusable outside the runtime module. No behavior change to existing callers.                                                                                                                           |
| 3   | `openclaw.plugin.json:4`                | Added `"skills": ["./skills"]`. The manifest now registers the shipped skill bundle so the loader auto-discovers `commune`, `commune-genui`, and `commune-setup` from the `skills/` directory.                                                    |

### Documentation fixes (SKILL.md files)

| #   | File                                    | Change                                                                                                                                                                                                                                      |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4   | `skills/commune-setup/SKILL.md:112-113` | Runtime requirements updated: OpenClaw `v2026.4.11+` (was `v2026.3.14+`), Node.js `22+` (was `18+`), removed irrelevant TypeScript requirement.                                                                                             |
| 5   | `skills/commune-setup/SKILL.md:307-338` | Skill install path replaced. Invalid `~/.openclaw/agents/<agent-name>/skills/` replaced with two correct options: plugin auto-discovery via manifest (recommended) and manual install via `skills.load.extraDirs` or `~/.openclaw/skills/`. |
| 6   | `skills/commune-setup/SKILL.md:192,240` | Voice marked as stub/preview with explicit warning note after the config template.                                                                                                                                                          |
| 7   | `skills/commune-setup/SKILL.md:352-395` | Forward-auth section added covering Authentik provider, config block, env var fallbacks (`COMMUNE_FORWARD_AUTH_*`), and behavior notes.                                                                                                     |
| 8   | `skills/commune/SKILL.md:42`            | Action list updated to include `sendWithEffect`, `thread-create`, `thread-list`, `thread-reply`.                                                                                                                                            |
| 9   | `skills/commune/SKILL.md:146-201`       | Full documentation sections with JSON examples added for all 4 missing actions. Field naming uses `message` (consistent with existing examples).                                                                                            |

## Verification Status

- **Plugin tests**: 202/202 passing (14 test files) — run twice, before and after `/simplify` review.
- **`/simplify` review**: Three-agent review (reuse, quality, efficiency) caught and fixed:
  - Inline URL construction replaced with shared `buildUrl` (trailing-slash + SSRF protection).
  - `content` field renamed to `message` in new action examples for consistency with existing skill doc convention.

## Deployment Notes

### What the infra agent needs to do

1. **No migration or schema changes.** All changes are to the plugin source and skill docs — no database, Redis, or infrastructure changes.

2. **Plugin rebuild required.** The `src/tools/commune-artifacts.ts` and `src/runtime.ts` changes require a plugin rebuild before deploying:

   ```bash
   cd openclaw-commune && pnpm build
   ```

3. **Manifest change is load-time.** The new `"skills": ["./skills"]` in `openclaw.plugin.json` takes effect on the next OpenClaw restart. No runtime reload mechanism — agents must be restarted to pick up the skill bundle registration.

4. **Artifact render URLs will change.** Any cached or bookmarked artifact render URLs using the old path (`/artifacts/:id/render`) will break. The correct path is now `/api/v1/artifacts/:id/render`. If there is a reverse proxy or CDN caching artifact URLs, the old pattern should either:
   - Be left to 404 naturally (recommended — old URLs were already broken since the gateway never served at that path), OR
   - Get a 301 redirect rule if there are external integrations linking to the old path format.

5. **Skill loading per the deployment decision** (from the original handoff):
   - Install the plugin normally.
   - Skills auto-load via the manifest `"skills": ["./skills"]` entry.
   - Expose `commune` and `commune-genui` to default agents via `agents.defaults.skills`.
   - Keep `commune-setup` restricted to operator/setup agents — its guidance is now corrected but remains an operator-facing tool.

### What did NOT change

- Plugin config schema (`configSchema` in `openclaw.plugin.json`) — unchanged.
- Channel adapter behavior (`src/channel.ts`) — no code changes, only skill docs now match what was already implemented.
- Forward-auth implementation (`src/forward-auth/`) — no code changes, only added documentation in `commune-setup`.
- Voice stub (`src/voice.ts`) — no code changes, only updated docs to accurately reflect stub status.

## Files Modified

```
openclaw-commune/
  openclaw.plugin.json                    # added skills entry
  src/runtime.ts                          # exported buildUrl
  src/tools/commune-artifacts.ts          # fixed render URL via buildUrl
  skills/commune/SKILL.md                 # added 4 actions + examples
  skills/commune-setup/SKILL.md           # version, paths, voice, forward-auth
```
