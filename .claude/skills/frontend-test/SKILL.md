---
name: frontend-test
description: Run E2E browser tests for Commune features (GenUI, visual effects, artifacts) using Chrome automation and REST API calls.
---

# Frontend E2E Test Skill

Run end-to-end browser tests for key Commune frontend features by coordinating:

- A **human test user** logged into Chrome (controlled via `mcp__claude-in-chrome__*` tools)
- An **agent user** that sends content via REST API (controlled via `curl` in Bash)

## Usage

```
/frontend-test [scenario]
```

**Scenario options:**

- (no args) - Run all scenarios
- `genui` - GenUI component message only
- `effects` - Visual effects only
- `artifacts` - Artifact upload & display only

---

## Phase 1: Prerequisites Check

Before anything else, verify the dev environment is running:

1. Check gateway is up: `curl -sf http://localhost:3000/api/v1/health`
2. Check web app is up: `curl -sf http://localhost:5173 -o /dev/null`
3. Call `mcp__claude-in-chrome__tabs_context_mcp` to verify Chrome extension is available

If any check fails, tell the user what's missing and stop.

---

## Phase 2: Setup Test Users

Two persistent test users (reused across runs):

| User  | Email                          | Password              | Purpose               |
| ----- | ------------------------------ | --------------------- | --------------------- |
| Human | `e2e-human@test.commune.local` | `E2eTestPassword123!` | Logged in via Chrome  |
| Agent | `e2e-agent@test.commune.local` | `E2eTestPassword123!` | Sends content via API |

**Password hash** (SHA-256 of `E2eTestPassword123!`):

```bash
PASSWORD_HASH=$(echo -n 'E2eTestPassword123!' | shasum -a 256 | cut -d' ' -f1)
```

### 2a. Register & verify users

For each user (human and agent):

1. Try to login via curl:
   ```bash
   curl -s -X POST http://localhost:3000/api/v1/auth/login \
     -H 'Content-Type: application/json' \
     -d "{\"email\":\"e2e-human@test.commune.local\",\"password\":\"$PASSWORD_HASH\"}"
   ```
2. If login returns 401 (INVALID_CREDENTIALS), register the user:
   ```bash
   curl -s -X POST http://localhost:3000/api/v1/auth/register \
     -H 'Content-Type: application/json' \
     -d "{\"email\":\"e2e-human@test.commune.local\",\"username\":\"e2e_human\",\"password\":\"$PASSWORD_HASH\"}"
   ```
3. After registration, verify email directly in the database:
   ```bash
   psql "$DATABASE_URL" -c "UPDATE user_credentials SET email_verified = true WHERE email = 'e2e-human@test.commune.local';"
   ```
   If `DATABASE_URL` is not set, use: `postgresql://commune:commune@localhost:5432/commune`
4. Login again to confirm it works

Repeat for agent user with email `e2e-agent@test.commune.local` and username `e2e_agent`.

### 2b. Create API token for agent

After logging in the agent user, extract the access token from the login response (`tokens.accessToken`), then create an API token:

```bash
curl -s -X POST http://localhost:3000/api/v1/tokens \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $AGENT_ACCESS_TOKEN" \
  -d '{"name":"e2e-test-token","scopes":["messages:send","messages:read","channels:read","agent:artifacts"]}'
```

Store the returned `token` value (starts with `cmc_`). This is the agent's API token for all subsequent API calls.

### 2c. Create or find "E2E Test Server"

1. Using the human user's access token, list the user's servers:
   ```bash
   curl -s http://localhost:3000/api/v1/servers \
     -H "Authorization: Bearer $HUMAN_ACCESS_TOKEN"
   ```
2. Look for a server named "E2E Test Server". If not found, create one:
   ```bash
   curl -s -X POST http://localhost:3000/api/v1/servers \
     -H "Authorization: Bearer $HUMAN_ACCESS_TOKEN" \
     -F 'name=E2E Test Server'
   ```
   The response includes `{ server, defaultChannel, defaultRole }`. Store the server ID, default channel ID, and default role ID.

### 2d. Invite agent to server

1. Create an invite from the human user:
   ```bash
   curl -s -X POST "http://localhost:3000/api/v1/servers/$SERVER_ID/invites" \
     -H 'Content-Type: application/json' \
     -H "Authorization: Bearer $HUMAN_ACCESS_TOKEN" \
     -d '{"maxUses":1}'
   ```
2. Extract the invite `code` from the response, then join as agent:
   ```bash
   curl -s -X POST "http://localhost:3000/api/v1/invites/$INVITE_CODE/join" \
     -H "Authorization: Bearer $AGENT_ACCESS_TOKEN"
   ```

### 2e. Grant agent UPLOAD_ARTIFACTS permission

The @everyone role's default permissions don't include `UPLOAD_ARTIFACTS` (bit 23 = `8388608`).

1. Get the current @everyone role permissions from the server details:

   ```bash
   curl -s "http://localhost:3000/api/v1/servers/$SERVER_ID" \
     -H "Authorization: Bearer $HUMAN_ACCESS_TOKEN"
   ```

   Find the role with name `@everyone` and get its `permissions` value (a string of a BigInt).

2. Compute new permissions by OR-ing with UPLOAD_ARTIFACTS:
   - `VIEW_ARTIFACTS = 1 << 22 = 4194304`
   - `UPLOAD_ARTIFACTS = 1 << 23 = 8388608`
   - New permissions = old_permissions | 4194304 | 8388608
   - Use bash arithmetic: `NEW_PERMS=$(( OLD_PERMS | 4194304 | 8388608 ))`

3. Update the @everyone role:
   ```bash
   curl -s -X PATCH "http://localhost:3000/api/v1/roles/$EVERYONE_ROLE_ID" \
     -H 'Content-Type: application/json' \
     -H "Authorization: Bearer $HUMAN_ACCESS_TOKEN" \
     -d "{\"permissions\":\"$NEW_PERMS\"}"
   ```

---

## Phase 3: Browser Login

1. `mcp__claude-in-chrome__tabs_create_mcp` - Create a new tab
2. `mcp__claude-in-chrome__navigate` to `http://localhost:5173/login`
3. Use `mcp__claude-in-chrome__form_input` to fill:
   - Email field: `e2e-human@test.commune.local`
   - Password field: `E2eTestPassword123!`
4. Use `mcp__claude-in-chrome__find` to locate the "Log In" button, then click it with `mcp__claude-in-chrome__computer` (click action)
5. Wait 2 seconds, then verify login success with `mcp__claude-in-chrome__read_page` - look for absence of login form or presence of server list
6. Navigate to the E2E Test Server by clicking on it in the sidebar. If needed, use `mcp__claude-in-chrome__find` to find "E2E Test Server" text, then click it.
7. Wait for the channel view to load, verify "general" channel is visible.

---

## Phase 4: Test Scenarios

### Scenario A: GenUI Component Message

**Goal:** Verify GenUI blocks render correctly when an agent sends a message with components.

1. Agent sends a message with GenUI components via curl:
   ```bash
   curl -s -X POST "http://localhost:3000/api/v1/channels/$CHANNEL_ID/messages" \
     -H 'Content-Type: application/json' \
     -H "X-Auth-Token: $AGENT_TOKEN" \
     -d '{
       "content": "E2E GenUI Test",
       "components": {
         "blocks": [
           { "type": "text", "text": "Hello from the E2E agent!" },
           { "type": "card", "title": "Test Card", "body": "Card body content" },
           { "type": "actions", "elements": [
             { "type": "button", "label": "Click Me", "actionId": "e2e-btn-1" }
           ]}
         ]
       }
     }'
   ```
2. Wait 2 seconds for WebSocket delivery
3. Assert via `mcp__claude-in-chrome__javascript_tool`:
   ```javascript
   // Check GenUI container exists
   const container = document.querySelector('[class*="ComponentBlocks"]');
   // Check text block rendered
   const hasText = document.body.innerText.includes(
     "Hello from the E2E agent!",
   );
   // Check card rendered
   const hasCard = document.body.innerText.includes("Test Card");
   // Check button rendered
   const hasButton = document.body.innerText.includes("Click Me");
   JSON.stringify({ container: !!container, hasText, hasCard, hasButton });
   ```
4. **PASS** if all four checks are true.

### Scenario B: Visual Effect (Confetti)

**Goal:** Verify visual effects trigger and display correctly when activated via UI.

1. Use `mcp__claude-in-chrome__find` to locate the button with text or aria-label "Toggle visual effects" or title "Visual Effects"
2. Click it with `mcp__claude-in-chrome__computer` (click action)
3. Wait 1 second for the effects panel to open
4. Use `mcp__claude-in-chrome__find` to locate "Confetti" in the effects panel
5. Click the Confetti button with `mcp__claude-in-chrome__computer`
6. Wait 2 seconds for the animation to start
7. Assert via `mcp__claude-in-chrome__javascript_tool`:
   ```javascript
   // Check overlay is visible
   const overlay = document.querySelector(
     '[class*="VisualEffectsOverlay_overlay"]',
   );
   // Check canvas exists for particle rendering
   const canvas = overlay ? overlay.querySelector("canvas") : null;
   // Check attribution text
   const attribution = document.querySelector(
     '[class*="VisualEffectsOverlay_attribution"]',
   );
   JSON.stringify({
     overlayVisible: !!overlay,
     canvasExists: !!canvas,
     hasAttribution: !!attribution,
   });
   ```
8. **PASS** if overlay is visible and canvas exists.

### Scenario C: Artifact Upload & Display

**Goal:** Verify artifacts can be created via API and browsed in the UI.

1. Agent creates an artifact via curl:
   ```bash
   curl -s -X POST "http://localhost:3000/api/v1/artifacts" \
     -H 'Content-Type: application/json' \
     -H "X-Auth-Token: $AGENT_TOKEN" \
     -d "{
       \"serverId\": \"$SERVER_ID\",
       \"channelId\": \"$CHANNEL_ID\",
       \"type\": \"markdown\",
       \"title\": \"E2E Test Artifact\",
       \"summary\": \"Test artifact from E2E\",
       \"content\": \"# Hello\\nThis is a test artifact.\"
     }"
   ```
2. In Chrome, use `mcp__claude-in-chrome__find` to locate the "Artifacts" button in the channel action bar
3. Click it with `mcp__claude-in-chrome__computer`
4. Wait 2 seconds for the artifact browser panel to load
5. Assert via `mcp__claude-in-chrome__javascript_tool`:
   ```javascript
   // Check artifact browser panel is visible
   const panel = document.querySelector('[class*="ArtifactBrowser_panel"]');
   // Check our artifact card exists
   const hasArtifact = document.body.innerText.includes("E2E Test Artifact");
   JSON.stringify({ panelVisible: !!panel, hasArtifact });
   ```
6. Use `mcp__claude-in-chrome__find` to locate "E2E Test Artifact" in the panel, click it
7. Wait 1 second for the viewer modal
8. Assert via `mcp__claude-in-chrome__javascript_tool`:
   ```javascript
   // Check artifact viewer modal is visible
   const modal = document.querySelector('[class*="ArtifactViewer_modal"]');
   // Check content rendered
   const hasContent = document.body.innerText.includes(
     "This is a test artifact",
   );
   JSON.stringify({ modalVisible: !!modal, hasContent });
   ```
9. **PASS** if panel is visible, artifact card exists, modal opens, and content renders.

---

## Phase 5: Cleanup & Report

1. Close the artifact viewer if open (press Escape or click close button)
2. Close the visual effects panel if open

Output a summary table:

```
## E2E Test Results

| Scenario         | Status    | Details |
|------------------|-----------|---------|
| GenUI Message    | PASS/FAIL | ...     |
| Visual Effect    | PASS/FAIL | ...     |
| Artifact Upload  | PASS/FAIL | ...     |

Overall: X/3 passed
```

If any scenario failed, include the specific assertion that failed and any error messages from the JavaScript assertions or curl responses.

---

## Key Implementation Notes

- **Password hashing**: The API expects SHA-256 hex of the password. The web login form handles hashing client-side, so enter the plaintext password in the browser form.
- **API token auth**: Use `X-Auth-Token: cmc_...` header. API tokens are exempt from CSRF checks.
- **Cookie auth**: For browser-based requests, the login form sets HTTP-only cookies automatically.
- **CSS module selectors**: Use `[class*="ComponentName_className"]` pattern since CSS modules mangle class names with hashes.
- **Visual effects**: These are WebSocket-broadcast events. The human user triggers them via UI clicks (no REST endpoint), testing the full E2E flow.
- **GenUI components field**: The `components` field is extracted from the raw JSON body, not from the Zod-validated schema. It must be passed as a top-level field alongside `content`.
- **GenUI block types**: Valid types include `text`, `card`, `actions`, `section`, `code`, `table`, `media-gallery`, `separator`, `progress`, `alert`, `badge-group`, `accordion`, `list`. Max 20 blocks per message.
- **Valid token scopes**: `agent:status`, `agent:artifacts`, `messages:send`, `messages:read`, `channels:read`, `ws:connect`
- **Artifact types**: `html`, `markdown`, `json`, `image`, `text`
- **Reusability**: The skill is designed so test users, server, and channel persist between runs. On subsequent runs, skip registration if login succeeds, skip server creation if "E2E Test Server" exists, and skip invite if agent is already a member.

## Reference Files

- Auth routes: `apps/gateway/src/modules/auth/routes.ts`
- Token routes: `apps/gateway/src/modules/tokens/routes.ts`
- Message routes: `apps/gateway/src/modules/messages/routes.ts`
- Component validation: `apps/gateway/src/modules/messages/component-validation.ts`
- Artifact routes: `apps/gateway/src/modules/agents/artifact-routes.ts`
- Server routes: `apps/gateway/src/modules/servers/routes.ts`
- Role routes: `apps/gateway/src/modules/roles/routes.ts`
- Invite routes: `apps/gateway/src/modules/invites/routes.ts`
- Permission definitions: `packages/types/src/entities/index.ts` (lines 205-242)
- Auth middleware: `apps/gateway/src/platform/auth-middleware.ts`
- Login form: `apps/web/src/components/auth/LoginForm/LoginForm.tsx`
- Visual effects button: `apps/web/src/components/server/ChannelHeader/ChannelHeader.tsx` (aria-label="Toggle visual effects")
- Visual effects overlay: `apps/web/src/components/shell/VisualEffectsOverlay/VisualEffectsOverlay.module.css`
- Artifact browser: `apps/web/src/components/ai/ArtifactBrowser/ArtifactBrowser.module.css`
- Artifact viewer: `apps/web/src/components/ai/ArtifactViewer/ArtifactViewer.module.css`
- GenUI component blocks: `apps/web/src/components/ai/ComponentBlocks/ComponentBlocks.module.css`
