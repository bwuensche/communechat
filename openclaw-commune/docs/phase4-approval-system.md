# Phase 4: Plugin Approval System & SDK Utility Adoption

## 1. Overview

Phase 4 covers two workstreams:

1. **Plugin Approval System** — Implementing `ChannelApprovalAdapter` and `ChannelApprovalCapability` so that approval requests (tool execution confirmations, plugin-level gating) render as interactive GenUI cards natively in Commune chat, with routing to both origin channels and approver DMs.

2. **SDK Utility Adoption** — Replacing hand-rolled code with OpenClaw SDK utilities (`createSubsystemLogger`, `KeyedAsyncQueue`, `createDedupeCache`, etc.) to reduce maintenance surface and align with upstream conventions.

---

## 2. Plugin Approval System

### 2.1 Architecture

The approval system uses a three-layer adapter architecture. Each adapter handles a distinct concern:

```
┌─────────────────────────────────────────────────────────┐
│                 ChannelApprovalAdapter                   │
│                                                         │
│  ┌──────────────────┐  ┌─────────────────────────────┐  │
│  │ DeliveryAdapter   │  │ RenderAdapter               │  │
│  │                  │  │  ┌─────────┐  ┌───────────┐ │  │
│  │ hasConfiguredDm  │  │  │  exec   │  │  plugin   │ │  │
│  │ shouldSuppress   │  │  │ pending │  │ pending   │ │  │
│  │ Forwarding       │  │  │ resolved│  │ resolved  │ │  │
│  └──────────────────┘  │  └─────────┘  └───────────┘ │  │
│                        └─────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────┐   │
│  │ NativeAdapter                                     │   │
│  │  describeDeliveryCapabilities                     │   │
│  │  resolveOriginTarget                              │   │
│  │  resolveApproverDmTargets                         │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

#### `ChannelApprovalDeliveryAdapter`

Handles routing decisions for approval messages:

- **`hasConfiguredDmRoute({ cfg })`** — Returns whether the account has DM capability configured (checks `dm.policy !== "disabled"` in `CommuneChannelConfig`). Takes only `{ cfg: OpenClawConfig }`.
- **`shouldSuppressForwardingFallback({ cfg, target, request })`** — Returns `false` for Commune since we support native delivery and don't need the SDK's forwarding fallback. Takes `{ cfg: OpenClawConfig; target: ChannelApprovalForwardTarget; request: ExecApprovalRequest }`.

#### `ChannelApprovalRenderAdapter`

Visual rendering of approval cards as GenUI components. Has two sub-sections:

- **`exec`** — For code/command execution approvals:
  - `buildPendingPayload({ cfg, request, target, nowMs })` — Builds a GenUI card showing the pending tool invocation with Approve/Deny buttons. Returns `ReplyPayload | null`.
  - `buildResolvedPayload({ cfg, resolved, target })` — Builds a GenUI card showing the approval resolution (approved/denied, by whom, when). Returns `ReplyPayload | null`.
- **`plugin`** — For custom plugin-level approvals (same parameter structure, uses `PluginApprovalRequest`/`PluginApprovalResolved` instead).

#### `ChannelApprovalNativeAdapter`

Controls how approval messages are delivered to Commune's surfaces:

- **`describeDeliveryCapabilities({ cfg, accountId?, approvalKind, request })`** — Returns a capabilities descriptor. Takes `approvalKind: ChannelApprovalKind` and `request: ChannelApprovalNativeRequest` (which is `ExecApprovalRequest | PluginApprovalRequest`):
  ```typescript
  {
    enabled: true,
    preferredSurface: "both",
    supportsOriginSurface: true,
    supportsApproverDmSurface: true,
    notifyOriginWhenDmOnly: true
  }
  ```
- **`resolveOriginTarget({ cfg, accountId?, approvalKind, request })`** — Extracts the channel/thread target from the approval request context and returns `ChannelApprovalNativeTarget | null`. The `request` contains `turnSourceTo`/`turnSourceThreadId` fields that provide the originating conversation.
- **`resolveApproverDmTargets({ cfg, accountId?, approvalKind, request })`** — Looks up allowed approvers from the server config's `users` list and returns an array of DM targets.

### 2.2 Types Needed

All types below should be added to `src/types/plugin-sdk.ts` under a new `// --- Approval System ---` section.

```typescript
// ─── Approval System ───────────────────────────────────────────────

/** Forward target for approval messages routed through the SDK's forwarding system. */
export interface ChannelApprovalForwardTarget {
  channel: string;
  to: string;
  accountId?: string | null;
  threadId?: string | number | null;
  source?: "session" | "target";
}

/** Delivery routing adapter — decides whether/how to route approvals. */
export interface ChannelApprovalDeliveryAdapter {
  hasConfiguredDmRoute?(params: { cfg: OpenClawConfig }): boolean;
  shouldSuppressForwardingFallback?(params: {
    cfg: OpenClawConfig;
    target: ChannelApprovalForwardTarget;
    request: ExecApprovalRequest;
  }): boolean;
}

/** Availability state for approval actions. */
export type ChannelActionAvailabilityState =
  | { kind: "enabled" }
  | { kind: "disabled" }
  | { kind: "unsupported" };

/** Discriminator for approval request origin. */
export type ChannelApprovalKind = "exec" | "plugin";

/** Which surface an approval is delivered to. */
export type ChannelApprovalNativeSurface = "origin" | "approver-dm";

/** A resolved target for native delivery. */
export interface ChannelApprovalNativeTarget {
  to: string;
  threadId?: string | number | null;
}

/** Preferred delivery surface — one specific surface or both. */
export type ChannelApprovalNativeDeliveryPreference =
  | ChannelApprovalNativeSurface
  | "both";

/** Capabilities descriptor returned by describeDeliveryCapabilities(). */
export interface ChannelApprovalNativeDeliveryCapabilities {
  enabled: boolean;
  preferredSurface: ChannelApprovalNativeDeliveryPreference;
  supportsOriginSurface: boolean;
  supportsApproverDmSurface: boolean;
  notifyOriginWhenDmOnly?: boolean;
}

/** The union of request types that native adapter methods receive. */
export type ChannelApprovalNativeRequest =
  | ExecApprovalRequest
  | PluginApprovalRequest;

/** Native adapter — controls delivery surface and target resolution. */
export interface ChannelApprovalNativeAdapter {
  describeDeliveryCapabilities(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeDeliveryCapabilities;

  resolveOriginTarget?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }):
    | ChannelApprovalNativeTarget
    | null
    | Promise<ChannelApprovalNativeTarget | null>;

  resolveApproverDmTargets?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget[] | Promise<ChannelApprovalNativeTarget[]>;
}

// ─── Approval Request / Resolution Stubs ────────────────────────────
//
// These are minimal stubs matching the OpenClaw SDK's approval types.
// They provide just enough shape for the render adapter signatures.

/** Payload nested inside an exec approval request. */
export interface ExecApprovalRequestPayload {
  command: string;
  commandPreview?: string | null;
  commandArgv?: string[];
  envKeys?: string[];
  cwd?: string | null;
  host?: string | null;
  security?: string | null;
  ask?: string | null;
  agentId?: string | null;
  sessionKey?: string | null;
  turnSourceChannel?: string | null;
  turnSourceTo?: string | null;
  turnSourceAccountId?: string | null;
  turnSourceThreadId?: string | number | null;
}

/** A pending exec approval request (tool/command execution). */
export interface ExecApprovalRequest {
  id: string;
  request: ExecApprovalRequestPayload;
  createdAtMs: number;
  expiresAtMs: number;
}

export type ExecApprovalDecision = "allow-once" | "allow-always" | "deny";

/** A resolved exec approval (approved or denied). */
export interface ExecApprovalResolved {
  id: string;
  decision: ExecApprovalDecision;
  resolvedBy?: string | null;
  ts: number;
  request?: ExecApprovalRequestPayload;
}

/** Payload nested inside a plugin approval request. */
export interface PluginApprovalRequestPayload {
  pluginId?: string | null;
  title: string;
  description: string;
  severity?: "info" | "warning" | "critical" | null;
  toolName?: string | null;
  toolCallId?: string | null;
  agentId?: string | null;
  sessionKey?: string | null;
  turnSourceChannel?: string | null;
  turnSourceTo?: string | null;
  turnSourceAccountId?: string | null;
  turnSourceThreadId?: string | number | null;
}

/** A pending plugin-level approval request. */
export interface PluginApprovalRequest {
  id: string;
  request: PluginApprovalRequestPayload;
  createdAtMs: number;
  expiresAtMs: number;
}

/** A resolved plugin-level approval. */
export interface PluginApprovalResolved {
  id: string;
  decision: ExecApprovalDecision;
  resolvedBy?: string | null;
  ts: number;
  request?: PluginApprovalRequestPayload;
}

/** Payload returned by render adapter methods — maps to a Commune message with GenUI components. */
export interface ReplyPayload {
  text: string;
  components?: unknown[];
}

/** Render adapter — builds GenUI card payloads for pending and resolved approvals. */
export interface ChannelApprovalRenderAdapter {
  exec?: {
    buildPendingPayload?(params: {
      cfg: OpenClawConfig;
      request: ExecApprovalRequest;
      target: ChannelApprovalForwardTarget;
      nowMs: number;
    }): ReplyPayload | null;
    buildResolvedPayload?(params: {
      cfg: OpenClawConfig;
      resolved: ExecApprovalResolved;
      target: ChannelApprovalForwardTarget;
    }): ReplyPayload | null;
  };
  plugin?: {
    buildPendingPayload?(params: {
      cfg: OpenClawConfig;
      request: PluginApprovalRequest;
      target: ChannelApprovalForwardTarget;
      nowMs: number;
    }): ReplyPayload | null;
    buildResolvedPayload?(params: {
      cfg: OpenClawConfig;
      resolved: PluginApprovalResolved;
      target: ChannelApprovalForwardTarget;
    }): ReplyPayload | null;
  };
}

/** Combined approval adapter — all three layers. */
export interface ChannelApprovalAdapter {
  delivery?: ChannelApprovalDeliveryAdapter;
  render?: ChannelApprovalRenderAdapter;
  native?: ChannelApprovalNativeAdapter;
}

/**
 * Full approval capability — extends the adapter with authorization
 * and availability checks from ChannelAuthAdapter. Implemented by the
 * SDK runtime, not the plugin. The plugin only provides the adapter;
 * this type is included for reference.
 */
export type ChannelApprovalCapability = ChannelApprovalAdapter & {
  authorizeActorAction?: (params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    senderId?: string | null;
    action: "approve";
    approvalKind: "exec" | "plugin";
  }) => {
    authorized: boolean;
    reason?: string;
  };

  getActionAvailabilityState?: (params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    action: "approve";
  }) => ChannelActionAvailabilityState;
};
```

Additionally, the `ChannelPlugin` interface needs an optional `approval` field:

```typescript
// In the ChannelPlugin interface, add:
approval?: ChannelApprovalAdapter;
```

### 2.3 Implementation Plan

#### Step 1: Type Stubs

**File:** `src/types/plugin-sdk.ts`

Add all types from section 2.2 to the end of the file, before the `// --- Commune-specific types ---` section. Also add the `approval?` field to the `ChannelPlugin` interface.

#### Step 2: Render Adapter

**File:** `src/approval-render.ts`

```typescript
/**
 * Approval render adapter — builds GenUI card payloads for approval requests.
 */
import type {
  ChannelApprovalRenderAdapter,
  ChannelApprovalForwardTarget,
  ExecApprovalRequest,
  ExecApprovalResolved,
  PluginApprovalRequest,
  PluginApprovalResolved,
  ReplyPayload,
  OpenClawConfig,
} from "./types/plugin-sdk.js";

// ─── Severity helpers ──────────────────────────────────────────────

const SEVERITY_LABELS: Record<string, string> = {
  info: "Info",
  warning: "Warning",
  critical: "Critical",
};

function severityColor(severity?: string): string {
  switch (severity) {
    case "critical":
      return "danger";
    case "warning":
      return "warning";
    default:
      return "secondary";
  }
}

// ─── Shared card builders ──────────────────────────────────────────

function buildActionButtons(approvalId: string): unknown[] {
  return [
    {
      type: "button",
      label: "Approve",
      action: `approval-approve:${approvalId}`,
      style: "primary",
    },
    {
      type: "button",
      label: "Deny",
      action: `approval-deny:${approvalId}`,
      style: "danger",
    },
  ];
}

function formatTimestamp(epochMs: number): string {
  return new Date(epochMs)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, " UTC");
}

function expiryLine(expiresAtMs: number, nowMs: number): string {
  const remainingSec = Math.max(0, Math.round((expiresAtMs - nowMs) / 1000));
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  return `Expires in ${min}:${sec.toString().padStart(2, "0")}`;
}

// ─── Exec Render ───────────────────────────────────────────────────

function buildExecPendingPayload(params: {
  cfg: OpenClawConfig;
  request: ExecApprovalRequest;
  target: ChannelApprovalForwardTarget;
  nowMs: number;
}): ReplyPayload | null {
  const { request, nowMs } = params;
  const payload = request.request;
  const preview = payload.commandPreview ?? payload.command;
  const lines = [`**Approval Required**`, "", `**Command:** \`${preview}\``];

  if (payload.agentId) lines.push(`**Agent:** ${payload.agentId}`);
  if (payload.sessionKey) lines.push(`**Session:** ${payload.sessionKey}`);

  lines.push("", expiryLine(request.expiresAtMs, nowMs));

  return {
    text: lines.join("\n"),
    components: [
      {
        type: "section",
        style: "warning",
        elements: buildActionButtons(request.id),
      },
    ],
  };
}

function buildExecResolvedPayload(params: {
  cfg: OpenClawConfig;
  resolved: ExecApprovalResolved;
  target: ChannelApprovalForwardTarget;
}): ReplyPayload | null {
  const { resolved } = params;
  const isAllowed =
    resolved.decision === "allow-once" || resolved.decision === "allow-always";
  const label = isAllowed ? "Approved" : "Denied";
  const resolvedBy = resolved.resolvedBy ?? "system";
  const preview = resolved.request?.commandPreview ?? resolved.request?.command;
  const lines = [`**${label}** by ${resolvedBy}`];

  if (preview) {
    lines.push("", `**Command:** \`${preview}\``);
  }

  lines.push(`**Resolved at:** ${formatTimestamp(resolved.ts)}`);

  return {
    text: lines.join("\n"),
    components: [
      {
        type: "section",
        style: isAllowed ? "success" : "danger",
        elements: [],
      },
    ],
  };
}

// ─── Plugin Render ─────────────────────────────────────────────────

function buildPluginPendingPayload(params: {
  cfg: OpenClawConfig;
  request: PluginApprovalRequest;
  target: ChannelApprovalForwardTarget;
  nowMs: number;
}): ReplyPayload | null {
  const { request, nowMs } = params;
  const payload = request.request;
  const severity = payload.severity ?? "info";
  const lines = [
    `**Approval Required** (${SEVERITY_LABELS[severity] ?? severity})`,
    "",
    `**Action:** ${payload.title}`,
  ];

  if (payload.description) {
    lines.push(`**Details:** ${payload.description}`);
  }

  if (payload.agentId) lines.push(`**Agent:** ${payload.agentId}`);
  if (payload.sessionKey) lines.push(`**Session:** ${payload.sessionKey}`);

  lines.push("", expiryLine(request.expiresAtMs, nowMs));

  return {
    text: lines.join("\n"),
    components: [
      {
        type: "section",
        style: severityColor(severity),
        elements: buildActionButtons(request.id),
      },
    ],
  };
}

function buildPluginResolvedPayload(params: {
  cfg: OpenClawConfig;
  resolved: PluginApprovalResolved;
  target: ChannelApprovalForwardTarget;
}): ReplyPayload | null {
  const { resolved } = params;
  const isAllowed =
    resolved.decision === "allow-once" || resolved.decision === "allow-always";
  const label = isAllowed ? "Approved" : "Denied";
  const resolvedBy = resolved.resolvedBy ?? "system";
  const lines = [
    `**${label}** by ${resolvedBy}`,
    "",
    `**Action:** ${resolved.request?.title ?? "unknown"}`,
    `**Resolved at:** ${formatTimestamp(resolved.ts)}`,
  ];

  return {
    text: lines.join("\n"),
    components: [
      {
        type: "section",
        style: isAllowed ? "success" : "danger",
        elements: [],
      },
    ],
  };
}

// ─── Export ─────────────────────────────────────────────────────────

export const communeApprovalRender: ChannelApprovalRenderAdapter = {
  exec: {
    buildPendingPayload: (params) => buildExecPendingPayload(params),
    buildResolvedPayload: (params) => buildExecResolvedPayload(params),
  },
  plugin: {
    buildPendingPayload: (params) => buildPluginPendingPayload(params),
    buildResolvedPayload: (params) => buildPluginResolvedPayload(params),
  },
};
```

#### Step 3: Native Adapter

**File:** `src/approval-native.ts`

```typescript
/**
 * Native approval adapter — resolves delivery targets for approval messages.
 */
import type {
  ChannelApprovalNativeAdapter,
  ChannelApprovalNativeDeliveryCapabilities,
  ChannelApprovalNativeTarget,
  ChannelApprovalKind,
  ChannelApprovalNativeRequest,
  OpenClawConfig,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

export const communeApprovalNative: ChannelApprovalNativeAdapter = {
  describeDeliveryCapabilities(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeDeliveryCapabilities {
    const config = getChannelConfig(params.cfg);
    const hasDm = config.dm.policy !== "disabled";

    return {
      enabled: true,
      preferredSurface: hasDm ? "both" : "origin",
      supportsOriginSurface: true,
      supportsApproverDmSurface: hasDm,
      notifyOriginWhenDmOnly: true,
    };
  },

  resolveOriginTarget(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget | null {
    // Extract origin from the request's turnSource fields
    const payload = params.request.request;
    const to = payload.turnSourceTo;
    if (!to) return null;

    const threadId = payload.turnSourceThreadId ?? undefined;
    if (threadId) {
      return { to: `thread:${threadId}`, threadId };
    }
    return { to };
  },

  resolveApproverDmTargets(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget[] {
    const config = getChannelConfig(params.cfg);

    // Look up the server from the config using turnSourceTo or similar.
    // For now, collect all users across all configured servers as potential approvers.
    const targets: ChannelApprovalNativeTarget[] = [];
    for (const serverEntry of Object.values(config.servers)) {
      if (!serverEntry.users?.length) continue;
      for (const userId of serverEntry.users) {
        targets.push({ to: `dm:${userId}` });
      }
    }
    return targets;
  },
};
```

#### Step 4: Delivery Adapter

**File:** `src/approval-delivery.ts`

```typescript
/**
 * Approval delivery adapter — routing decisions for approval messages.
 */
import type {
  ChannelApprovalDeliveryAdapter,
  ChannelApprovalForwardTarget,
  ExecApprovalRequest,
  OpenClawConfig,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

export const communeApprovalDelivery: ChannelApprovalDeliveryAdapter = {
  hasConfiguredDmRoute(params: { cfg: OpenClawConfig }): boolean {
    const config = getChannelConfig(params.cfg);
    return config.dm.policy !== "disabled";
  },

  shouldSuppressForwardingFallback(_params: {
    cfg: OpenClawConfig;
    target: ChannelApprovalForwardTarget;
    request: ExecApprovalRequest;
  }): boolean {
    // Commune supports native delivery — no need for forwarding fallback
    return false;
  },
};
```

#### Step 5: Wire into Channel Plugin

**File:** `src/channel.ts` — Add the `approval` field to `communePlugin`.

Add imports at the top:

```typescript
import { communeApprovalDelivery } from "./approval-delivery.js";
import { communeApprovalRender } from "./approval-render.js";
import { communeApprovalNative } from "./approval-native.js";
```

Add the adapter to the plugin object (after `conversationBindings`):

```typescript
// ─── Approval Adapter ──────────────────────────────────────────────

approval: {
  delivery: communeApprovalDelivery,
  render: communeApprovalRender,
  native: communeApprovalNative,
},
```

#### Step 6: Commune-side UI

The Commune web app (`apps/web/`) needs to handle approval-specific component interactions. This work is in the main Commune repo, not the plugin.

**Detection:** When the web app receives a `component:interaction` event where `interactionAction` starts with `"approval-"`, it should:

1. Parse the action: `approval-approve:<approvalId>` or `approval-deny:<approvalId>`
2. Forward the interaction to the OpenClaw SDK via the existing component interaction pipeline
3. The SDK will call back into the plugin's render adapter to produce the resolved card

**Styling:** Approval cards should be visually distinct:

- `style: "warning"` sections get an amber/yellow left border
- `style: "danger"` sections get a red left border
- `style: "success"` sections get a green left border
- `style: "secondary"` sections get a neutral border
- The Approve button uses the primary action color
- The Deny button uses the danger/destructive color

**Existing support:** The Commune web app already handles `component:interaction` events and routes them back through the WebSocket. The `interactionAction` field is already parsed in `src/inbound.ts` (see `extractComponentInteraction`). The main work is adding visual differentiation for approval cards.

### 2.4 GenUI Card Design

#### Pending Approval Card

```
┌──────────────────────────────────────────────┐
│ [warning border]                             │
│                                              │
│ **Approval Required** (Warning)              │
│                                              │
│ **Tool:** bash                               │
│ **Command:** `rm -rf /tmp/build`             │
│ **Agent:** coding-agent                      │
│ **Session:** code-review-channel             │
│                                              │
│  [ Approve ]  [ Deny ]                       │
│                                              │
│ Expires in 5:00                              │
└──────────────────────────────────────────────┘
```

The card is composed of:

- **Text body:** Markdown-formatted approval details
- **Components array:** A single `section` element with:
  - `type: "section"`
  - `style`: Maps to visual severity (`"warning"`, `"danger"`, `"secondary"`)
  - `elements`: Two button elements with `action` strings:
    - `approval-approve:<id>` — triggers the approve flow
    - `approval-deny:<id>` — triggers the deny flow

#### Resolved Approval Card

```
┌──────────────────────────────────────────────┐
│ [success border]                             │
│                                              │
│ **Approved** by alice                        │
│                                              │
│ **Tool:** bash                               │
│ **Command:** `rm -rf /tmp/build`             │
│ **Resolved at:** 2026-04-02 10:30:15 UTC     │
└──────────────────────────────────────────────┘
```

The resolved card replaces the pending card's buttons with an empty `elements` array and changes the `style` to `"success"` or `"danger"` based on the outcome.

#### Interaction Flow

```
1. SDK calls render.exec.buildPendingPayload({ cfg, request, target, nowMs })
2. Plugin returns ReplyPayload | null → sent as Commune message
3. User clicks [Approve] → component:interaction event
4. Commune WS sends { type: "component:interaction", action: "approval-approve:<id>", ... }
5. Plugin's inbound.ts normalizes to InboundMessage with interactionAction
6. SDK processes the approval action
7. SDK calls render.exec.buildResolvedPayload({ cfg, resolved, target })
8. Plugin returns ReplyPayload | null → sent as edit to the original message
```

### 2.5 Testing Strategy

#### Unit Tests: Render Adapter

**File:** `src/approval-render.test.ts`

```typescript
import { describe, it, expect } from "vitest";
import { communeApprovalRender } from "./approval-render.js";
import type { OpenClawConfig } from "./types/plugin-sdk.js";

describe("approval-render", () => {
  const mockCfg = {} as OpenClawConfig;
  const mockTarget = { channel: "commune", to: "channel:ch-1" };

  describe("exec.buildPendingPayload", () => {
    it("should include command and approve/deny buttons", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.exec!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-1",
          request: { command: "ls -la", commandPreview: "ls -la" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 300_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload).not.toBeNull();
      expect(payload!.text).toContain("`ls -la`");
      expect(payload!.components).toHaveLength(1);

      const section = payload!.components![0] as Record<string, unknown>;
      expect(section.style).toBe("warning");
      const elements = section.elements as Array<Record<string, unknown>>;
      expect(elements).toHaveLength(2);
      expect(elements[0].action).toBe("approval-approve:apr-1");
      expect(elements[1].action).toBe("approval-deny:apr-1");
    });

    it("should include expiry line", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.exec!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-2",
          request: { command: "bash" },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 300_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload!.text).toContain("Expires in");
    });
  });

  describe("exec.buildResolvedPayload", () => {
    it("should show approved outcome with success style", () => {
      const payload = communeApprovalRender.exec!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-1",
          decision: "allow-once",
          resolvedBy: "alice",
          ts: Date.now(),
          request: { command: "bash" },
        },
        target: mockTarget,
      });

      expect(payload).not.toBeNull();
      expect(payload!.text).toContain("Approved");
      expect(payload!.text).toContain("alice");
      const section = payload!.components![0] as Record<string, unknown>;
      expect(section.style).toBe("success");
    });

    it("should show denied outcome with danger style", () => {
      const payload = communeApprovalRender.exec!.buildResolvedPayload!({
        cfg: mockCfg,
        resolved: {
          id: "apr-1",
          decision: "deny",
          resolvedBy: "bob",
          ts: Date.now(),
          request: { command: "bash" },
        },
        target: mockTarget,
      });

      expect(payload).not.toBeNull();
      expect(payload!.text).toContain("Denied");
      expect(payload!.text).toContain("bob");
      const section = payload!.components![0] as Record<string, unknown>;
      expect(section.style).toBe("danger");
    });
  });

  describe("plugin.buildPendingPayload", () => {
    it("should include title and description", () => {
      const nowMs = Date.now();
      const payload = communeApprovalRender.plugin!.buildPendingPayload!({
        cfg: mockCfg,
        request: {
          id: "apr-10",
          request: {
            title: "deploy-production",
            description: "Deploy v2.1.0 to production cluster",
            severity: "critical",
          },
          createdAtMs: nowMs,
          expiresAtMs: nowMs + 120_000,
        },
        target: mockTarget,
        nowMs,
      });

      expect(payload).not.toBeNull();
      expect(payload!.text).toContain("deploy-production");
      expect(payload!.text).toContain("Deploy v2.1.0");
      expect(payload!.text).toContain("Critical");
      const section = payload!.components![0] as Record<string, unknown>;
      expect(section.style).toBe("danger");
    });
  });
});
```

#### Unit Tests: Native Adapter

**File:** `src/approval-native.test.ts`

```typescript
import { describe, it, expect } from "vitest";
import { communeApprovalNative } from "./approval-native.js";
import type {
  OpenClawConfig,
  ExecApprovalRequest,
} from "./types/plugin-sdk.js";

function makeConfig(overrides: Record<string, unknown> = {}): OpenClawConfig {
  return {
    channels: {
      commune: {
        accounts: {
          default: { token: "t", baseUrl: "http://localhost", enabled: true },
        },
        serverPolicy: "allowlist",
        servers: {
          "server-1": {
            requireMention: false,
            users: ["user-a", "user-b"],
            channels: {},
          },
        },
        dm: { policy: "allowlist", allowFrom: ["user-a"] },
        ...overrides,
      },
    },
  };
}

const mockRequest: ExecApprovalRequest = {
  id: "apr-1",
  request: {
    command: "ls",
    turnSourceTo: "channel:ch-1",
  },
  createdAtMs: Date.now(),
  expiresAtMs: Date.now() + 300_000,
};

describe("approval-native", () => {
  describe("describeDeliveryCapabilities", () => {
    it("should report both surfaces when DM is enabled", () => {
      const caps = communeApprovalNative.describeDeliveryCapabilities({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(caps.enabled).toBe(true);
      expect(caps.preferredSurface).toBe("both");
      expect(caps.supportsApproverDmSurface).toBe(true);
    });

    it("should report origin-only when DM is disabled", () => {
      const caps = communeApprovalNative.describeDeliveryCapabilities({
        cfg: makeConfig({ dm: { policy: "disabled" } }),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(caps.preferredSurface).toBe("origin");
      expect(caps.supportsApproverDmSurface).toBe(false);
    });
  });

  describe("resolveOriginTarget", () => {
    it("should return target from turnSourceTo", () => {
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("channel:ch-1");
    });

    it("should return thread target when turnSourceThreadId is present", () => {
      const threadRequest = {
        ...mockRequest,
        request: {
          ...mockRequest.request,
          turnSourceTo: "channel:ch-1",
          turnSourceThreadId: "thr-1",
        },
      };
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: threadRequest,
      });
      expect(target).not.toBeNull();
      expect(target!.to).toBe("thread:thr-1");
      expect(target!.threadId).toBe("thr-1");
    });

    it("should return null when turnSourceTo is missing", () => {
      const noSourceRequest = {
        ...mockRequest,
        request: { command: "ls" },
      };
      const target = communeApprovalNative.resolveOriginTarget!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: noSourceRequest,
      });
      expect(target).toBeNull();
    });
  });

  describe("resolveApproverDmTargets", () => {
    it("should return DM targets for configured server users", () => {
      const targets = communeApprovalNative.resolveApproverDmTargets!({
        cfg: makeConfig(),
        approvalKind: "exec",
        request: mockRequest,
      });
      expect(targets).toHaveLength(2);
      expect(targets[0].to).toBe("dm:user-a");
      expect(targets[1].to).toBe("dm:user-b");
    });
  });
});
```

#### Unit Tests: Delivery Adapter

**File:** `src/approval-delivery.test.ts`

```typescript
import { describe, it, expect } from "vitest";
import { communeApprovalDelivery } from "./approval-delivery.js";

describe("approval-delivery", () => {
  it("should report DM route configured when DM policy is not disabled", () => {
    const result = communeApprovalDelivery.hasConfiguredDmRoute!({
      cfg: { channels: { commune: { dm: { policy: "open" } } } },
    });
    expect(result).toBe(true);
  });

  it("should report no DM route when DM policy is disabled", () => {
    const result = communeApprovalDelivery.hasConfiguredDmRoute!({
      cfg: { channels: { commune: { dm: { policy: "disabled" } } } },
    });
    expect(result).toBe(false);
  });

  it("should not suppress forwarding fallback", () => {
    const result = communeApprovalDelivery.shouldSuppressForwardingFallback!({
      cfg: {} as OpenClawConfig,
      target: { channel: "commune", to: "channel:ch-1" },
      request: {
        id: "apr-1",
        request: { command: "ls" },
        createdAtMs: Date.now(),
        expiresAtMs: Date.now() + 300_000,
      },
    });
    expect(result).toBe(false);
  });
});
```

#### Integration Test

**File:** `src/approval-integration.test.ts`

Test the full flow: build a pending card, simulate a button click interaction, build the resolved card.

```typescript
import { describe, it, expect } from "vitest";
import { communeApprovalRender } from "./approval-render.js";
import type {
  ExecApprovalRequest,
  ExecApprovalResolved,
  OpenClawConfig,
} from "./types/plugin-sdk.js";

describe("approval integration", () => {
  it("should produce a valid pending → resolved flow", () => {
    const nowMs = Date.now();
    const mockCfg = {} as OpenClawConfig;
    const mockTarget = { channel: "commune", to: "channel:ch-1" };

    const request: ExecApprovalRequest = {
      id: "apr-flow-1",
      request: {
        command: "npm run build",
        commandPreview: "npm run build",
      },
      createdAtMs: nowMs,
      expiresAtMs: nowMs + 300_000,
    };

    // Step 1: Build pending card
    const pending = communeApprovalRender.exec!.buildPendingPayload!({
      cfg: mockCfg,
      request,
      target: mockTarget,
      nowMs,
    });
    expect(pending).not.toBeNull();
    expect(pending!.text).toContain("Approval Required");

    // Simulate: extract the approve action from the button
    const section = pending!.components![0] as Record<string, unknown>;
    const buttons = section.elements as Array<Record<string, unknown>>;
    const approveAction = buttons[0].action as string;
    expect(approveAction).toBe("approval-approve:apr-flow-1");

    // Parse the action (as the inbound handler would)
    const [actionType, approvalId] = approveAction.split(":");
    expect(actionType).toBe("approval-approve");
    expect(approvalId).toBe("apr-flow-1");

    // Step 2: Build resolved card
    const resolved: ExecApprovalResolved = {
      id: approvalId!,
      decision: "allow-once",
      resolvedBy: "alice",
      ts: Date.now(),
      request: { command: "npm run build", commandPreview: "npm run build" },
    };

    const resolvedPayload = communeApprovalRender.exec!.buildResolvedPayload!({
      cfg: mockCfg,
      resolved,
      target: mockTarget,
    });
    expect(resolvedPayload).not.toBeNull();
    expect(resolvedPayload!.text).toContain("Approved");
    expect(resolvedPayload!.text).toContain("alice");

    // Resolved card should have no buttons
    const resolvedSection = resolvedPayload!.components![0] as Record<
      string,
      unknown
    >;
    const resolvedElements = resolvedSection.elements as unknown[];
    expect(resolvedElements).toHaveLength(0);
  });
});
```

---

## 3. SDK Utility Adoption

### 3.1 `createSubsystemLogger`

**Current:** The plugin manually prefixes log messages with `[commune]`:

```typescript
// src/index.ts
api.logger.info("[commune] Plugin registered (mode: ...)");

// src/gateway.ts
log.info("Connecting to Commune gateway", { accountId, url: wsUrl });
```

Some calls include the prefix, others don't — inconsistent.

**After:** Use `createSubsystemLogger("commune")` to get an auto-prefixed logger. The function takes a single `subsystem: string` argument (not a logger instance):

```typescript
import { createSubsystemLogger } from "openclaw/plugin-sdk/core";

const log = createSubsystemLogger("commune");
log.info("Plugin registered"); // → "[commune] Plugin registered"
```

**Files to modify:**

- `src/runtime.ts` — Store the subsystem logger on `CommuneRuntime`
- `src/index.ts` — Create the logger during `register()`, use it for registration logs
- `src/gateway.ts` — Use `runtime.log` instead of `runtime.api.logger`
- `src/outbound.ts` — Same

**Complexity:** Low. Mechanical find-and-replace. No behavior change.

### 3.2 `generateSecureToken` / `generateSecureUuid`

**Current:** ACP session keys in `src/acp.ts` use `createHash("sha256")` from Node's `crypto` module for deterministic hashing:

```typescript
const hash = createHash("sha256")
  .update(`${spec.channel}:${spec.accountId}:${spec.conversationId}`)
  .digest("hex")
  .slice(0, 16);
```

**Assessment:** The current approach is correct — ACP session keys _must_ be deterministic (same input = same key). `generateSecureToken` produces random tokens, which would break the session key contract.

**Adopt only for:** Non-deterministic token generation if any is added in future (e.g., nonce generation for outbound messages). Currently there are no such use cases.

**Complexity:** Low (if adopted). Currently: no change needed.

### 3.3 `KeyedAsyncQueue` / `enqueueKeyedTask`

**Current:** `src/outbound.ts` has no serialization of per-channel operations. If the SDK or agent sends multiple messages rapidly to the same channel, the requests fire concurrently and may arrive out of order.

**After:** Wrap outbound sends in a `KeyedAsyncQueue` keyed by the target channel/DM/thread ID:

```typescript
import { KeyedAsyncQueue } from "@openclaw/sdk/utils";

const outboundQueue = new KeyedAsyncQueue();

export async function sendText(
  runtime: CommuneRuntime,
  options: SendOptions,
): Promise<SendResult> {
  const queueKey = options.target.id;
  return outboundQueue.enqueue(queueKey, () => sendTextImpl(runtime, options));
}
```

**Files to modify:**

- `src/outbound.ts` — Wrap `sendText` and `sendMedia` in the queue

**Complexity:** Medium. Need to ensure error handling propagates correctly through the queue, and that the queue doesn't cause deadlocks if a send triggers a recursive send (unlikely but worth verifying).

### 3.4 `createDedupeCache`

**Current:** `src/inbound.ts` has no message deduplication. On WebSocket reconnect, the server may replay recent messages, causing double-processing.

**After:** Use `createDedupeCache` keyed by the message `nonce` (or `id` as fallback) to skip already-processed messages:

```typescript
import { createDedupeCache } from "openclaw/plugin-sdk/core";

// createDedupeCache returns { check, peek, delete, clear, size }.
// check(key) returns true if already seen (and marks it as seen), false if new.
// No generic type parameter — the cache stores keys only, not values.
const dedupeCache = createDedupeCache({ maxSize: 500, ttlMs: 60_000 });

export function normalizeWsEvent(
  event: WsEvent,
  api: PluginAPI,
): InboundMessage | null {
  const msg = extractMessage(event);
  if (!msg) return null;

  // Dedup by nonce (preferred) or message ID.
  // check() returns true if the key was already seen, false if new.
  const dedupeKey = msg.nonce ?? msg.id;
  if (dedupeCache.check(dedupeKey)) {
    api.logger.debug(`[commune] Skipping duplicate message ${dedupeKey}`);
    return null;
  }

  if (!shouldProcess(api, msg)) return null;
  return msg;
}
```

**Files to modify:**

- `src/inbound.ts` — Add dedup check in `normalizeWsEvent`

**Complexity:** Medium. Need to choose appropriate `maxSize` and `ttlMs` values. The cache should survive reconnects but not grow unbounded. 500 entries with 60s TTL is a reasonable starting point.

### 3.5 `stripChannelTargetPrefix` / `stripTargetKindPrefix`

**Current:** `src/channel.ts` has a `parseTarget()` function that manually parses `"channel:123"`, `"dm:userId"`, `"thread:456"` targets:

```typescript
function parseTarget(to: string): MessageTarget {
  const colonIdx = to.indexOf(":");
  if (colonIdx === -1) return { type: "channel", id: to };
  const prefix = to.slice(0, colonIdx);
  const id = to.slice(colonIdx + 1);
  switch (prefix) { ... }
}
```

**Assessment:** The current implementation is 15 lines, clear, and correct. The SDK helpers would save a few lines but add a dependency for trivial logic.

**Recommendation:** Skip unless the SDK helpers add validation or normalization that the current code doesn't handle. The current approach is simple enough to maintain inline.

**Complexity:** Low (if adopted). Currently: no change recommended.

---

## 4. Prerequisites

| Prerequisite                                                    | Status               | Notes                                                                                           |
| --------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------- |
| Phase 1-3 complete (breaking changes fixed, type stubs current) | Required             | Approval types build on the existing adapter type system                                        |
| GenUI component interaction support in Commune web app          | Already implemented  | `component:interaction` events flow through the WS and are normalized in `src/inbound.ts`       |
| `ChannelPlugin` interface supports `approval?` field            | Needed               | Add to `src/types/plugin-sdk.ts`                                                                |
| SDK utilities available in the plugin's dependency tree         | Needed for Section 3 | `@openclaw/sdk/utils` must be importable                                                        |
| Commune web app approval card styling                           | Optional             | Cards will render with existing GenUI styling; custom severity borders are a visual enhancement |

---

## 5. Estimated Scope

| Item                         | New Files                      | Modified Files                             | Test Files                             |
| ---------------------------- | ------------------------------ | ------------------------------------------ | -------------------------------------- |
| Approval types               | 0                              | 1 (`src/types/plugin-sdk.ts`)              | 0                                      |
| Approval render adapter      | 1 (`src/approval-render.ts`)   | 0                                          | 1 (`src/approval-render.test.ts`)      |
| Approval native adapter      | 1 (`src/approval-native.ts`)   | 0                                          | 1 (`src/approval-native.test.ts`)      |
| Approval delivery adapter    | 1 (`src/approval-delivery.ts`) | 0                                          | 1 (`src/approval-delivery.test.ts`)    |
| Wire into channel plugin     | 0                              | 1 (`src/channel.ts`)                       | 0                                      |
| Integration test             | 0                              | 0                                          | 1 (`src/approval-integration.test.ts`) |
| Commune web app card styling | 0                              | 2-3 (`apps/web/`)                          | 1                                      |
| SDK: `createSubsystemLogger` | 0                              | 3 (`runtime.ts`, `index.ts`, `gateway.ts`) | update existing                        |
| SDK: `KeyedAsyncQueue`       | 0                              | 1 (`outbound.ts`)                          | update existing                        |
| SDK: `createDedupeCache`     | 0                              | 1 (`inbound.ts`)                           | update existing                        |

**Total: 3 new source files, 1 type file update, 1 plugin wiring update, 4 new test files, 5-8 files modified for SDK utilities.**

---

## 7. Implementation Notes (Post-Implementation)

### ApprovalBlock Discovery

During implementation, we discovered that the Commune web app already has a dedicated `ApprovalBlock` component (`apps/web/src/components/ai/ComponentBlocks/ApprovalBlock.tsx`) with full type definition, rendering, styling, and interaction support. This significantly simplified the implementation.

### Changes from Original Plan

1. **No generic section+button cards** — The render adapter now emits `{ type: "approval" }` blocks matching the existing `ApprovalBlock` type, instead of generic sections with button elements.

2. **Action ID format** — Changed from `approval-approve:{id}` to simple `approval-approve` / `approval-deny`. The server's `ACTION_ID_REGEX` (`/^[a-zA-Z0-9_-]+$/`) rejects colons. The approval ID is correlated via the message context by the OpenClaw SDK.

3. **ComponentMessage structure** — Plugin returns `{ blocks: [...] }` objects (matching `ComponentMessage` type), not flat arrays. The outbound guard was also fixed (`components?.length` to `components`).

4. **No new rendering code needed in web app** — Only a minor fix: added "expired" border style case. All rendering, status badges, code preview, signer avatars, and button interactions were already implemented.

5. **SDK utility adoption deferred** — Items 3.1-3.5 require importing from `openclaw/plugin-sdk/*`, which isn't available in the standalone plugin. Deferred until monorepo migration.

---

## 6. Open Questions

1. **Two-phase approvals** — Should critical actions (severity `"critical"`) require a second confirmation step? This would add complexity to both the render adapter (three-state card: pending → confirming → resolved) and the SDK integration. Recommendation: defer to a later phase unless there's a concrete use case driving it.

2. **Approval DM threading** — Should approvals sent to approver DMs be grouped in a dedicated thread per agent session? This would reduce DM noise for approvers managing multiple agents. The `resolveApproverDmTargets` return type already supports `threadId`, so the adapter is ready for this.

3. **Expired approval behavior** — Should expired approvals (past `timeoutMs`) auto-deny or sit as stale pending cards? The SDK likely handles this, but the render adapter needs to know whether to produce a "timed out" resolved card. Recommendation: let the SDK auto-deny and call `buildResolvedPayload` with `decision: "deny"` and `resolvedBy: "system"`.

4. **Live countdown vs. static expiry** — The current design shows a static "Expires in 5:00" snapshot. A live countdown would require either:
   - Client-side JavaScript in the GenUI card (if Commune supports it)
   - Periodic message edits from the plugin (expensive, noisy)

   Recommendation: use static expiry time for v1. If the Commune web app gains support for client-side timers in GenUI components, upgrade later.

5. **Approver authorization** — The `ChannelApprovalCapability.authorizeActorAction` method is implemented by the SDK runtime, not the plugin. However, the plugin's `resolveApproverDmTargets` determines _who_ receives the approval DM. Should the plugin also influence who is _authorized_ to approve? Current design: anyone who can click the button can approve. The SDK's `authorizeActorAction` can restrict this based on the server's `users` list if needed.
