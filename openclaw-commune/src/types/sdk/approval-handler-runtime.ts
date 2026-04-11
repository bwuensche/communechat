/**
 * SDK type shim for openclaw/plugin-sdk/approval-handler-runtime.
 * Mirrors the centralized approval lifecycle adapter types from OpenClaw v2026.4.11.
 */

// Re-export types that Commune already defines locally
import type {
  OpenClawConfig,
  ExecApprovalRequest,
  ExecApprovalResolved,
  PluginApprovalRequest,
  PluginApprovalResolved,
  ChannelApprovalKind,
} from "../plugin-sdk.js";

export type ApprovalRequest = ExecApprovalRequest | PluginApprovalRequest;
export type ApprovalResolved = ExecApprovalResolved | PluginApprovalResolved;

export type ChannelApprovalCapabilityHandlerContext = {
  cfg: OpenClawConfig;
  accountId?: string | null;
  gatewayUrl?: string;
  context?: unknown;
};

export type ChannelApprovalNativeFinalAction<TPayload> =
  | { kind: "update"; payload: TPayload }
  | { kind: "delete" }
  | { kind: "clear-actions" }
  | { kind: "leave" };

// ─── View Model Types ──────────────────────────────────────────────

export type ApprovalActionView = {
  label: string;
  commandPreview?: string;
  ask?: string;
  security?: string;
  cwd?: string;
  host?: string;
  envKeys?: string[];
  pluginTitle?: string;
  pluginDescription?: string;
  pluginSeverity?: "info" | "warning" | "critical" | null;
};

export type ApprovalMetadataView = {
  agentId?: string | null;
  sessionKey?: string | null;
  channel?: string | null;
  expiresInMs?: number;
};

export type PendingApprovalView = {
  action: ApprovalActionView;
  metadata: ApprovalMetadataView;
};

export type ResolvedApprovalView = {
  action: ApprovalActionView;
  metadata: ApprovalMetadataView;
  decision: string;
  resolvedBy?: string | null;
};

export type ExpiredApprovalView = {
  action: ApprovalActionView;
  metadata: ApprovalMetadataView;
};

export type ExecApprovalPendingView = PendingApprovalView;
export type ExecApprovalResolvedView = ResolvedApprovalView;
export type ExecApprovalExpiredView = ExpiredApprovalView;
export type PluginApprovalPendingView = PendingApprovalView;
export type PluginApprovalResolvedView = ResolvedApprovalView;
export type PluginApprovalExpiredView = ExpiredApprovalView;

// ─── Planned / Prepared Target ─────────────────────────────────────

export type ChannelApprovalNativePlannedTarget = {
  surface: "origin" | "approver-dm";
  to: string;
  threadId?: string | number | null;
};

export type PreparedChannelNativeApprovalTarget<TPreparedTarget = unknown> = {
  planned: ChannelApprovalNativePlannedTarget;
  prepared: TPreparedTarget;
};

// ─── Event Kind ────────────────────────────────────────────────────

export type ExecApprovalChannelRuntimeEventKind = "exec" | "plugin";

// ─── Availability Adapter ──────────────────────────────────────────

export type ChannelApprovalNativeAvailabilityAdapter = {
  isConfigured: (params: ChannelApprovalCapabilityHandlerContext) => boolean;
  shouldHandle: (
    params: ChannelApprovalCapabilityHandlerContext & {
      request: ApprovalRequest;
    },
  ) => boolean;
};

// ─── Presentation Adapter ──────────────────────────────────────────

export type ChannelApprovalNativePresentationAdapter<
  TPendingPayload = unknown,
  TFinalPayload = unknown,
> = {
  buildPendingPayload: (
    params: ChannelApprovalCapabilityHandlerContext & {
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      nowMs: number;
      view: PendingApprovalView;
    },
  ) => TPendingPayload | Promise<TPendingPayload>;
  buildResolvedResult: (
    params: ChannelApprovalCapabilityHandlerContext & {
      request: ApprovalRequest;
      resolved: ApprovalResolved;
      view: ResolvedApprovalView;
      entry: unknown;
    },
  ) =>
    | ChannelApprovalNativeFinalAction<TFinalPayload>
    | Promise<ChannelApprovalNativeFinalAction<TFinalPayload>>;
  buildExpiredResult: (
    params: ChannelApprovalCapabilityHandlerContext & {
      request: ApprovalRequest;
      view: ExpiredApprovalView;
      entry: unknown;
    },
  ) =>
    | ChannelApprovalNativeFinalAction<TFinalPayload>
    | Promise<ChannelApprovalNativeFinalAction<TFinalPayload>>;
};

// ─── Transport Adapter ─────────────────────────────────────────────

export type ChannelApprovalNativeTransportAdapter<
  TPreparedTarget = unknown,
  TPendingEntry = unknown,
  TPendingPayload = unknown,
  TFinalPayload = unknown,
> = {
  prepareTarget: (
    params: ChannelApprovalCapabilityHandlerContext & {
      plannedTarget: ChannelApprovalNativePlannedTarget;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: TPendingPayload;
    },
  ) =>
    | PreparedChannelNativeApprovalTarget<TPreparedTarget>
    | null
    | Promise<PreparedChannelNativeApprovalTarget<TPreparedTarget> | null>;
  deliverPending: (
    params: ChannelApprovalCapabilityHandlerContext & {
      plannedTarget: ChannelApprovalNativePlannedTarget;
      preparedTarget: TPreparedTarget;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: TPendingPayload;
    },
  ) => TPendingEntry | null | Promise<TPendingEntry | null>;
  updateEntry?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      entry: TPendingEntry;
      payload: TFinalPayload;
      phase: "resolved" | "expired";
    },
  ) => Promise<void>;
  deleteEntry?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      entry: TPendingEntry;
      phase: "resolved" | "expired";
    },
  ) => Promise<void>;
};

// ─── Interaction Adapter ───────────────────────────────────────────

export type ChannelApprovalNativeInteractionAdapter<
  TPendingEntry = unknown,
  TBinding = unknown,
> = {
  bindPending?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      entry: TPendingEntry;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: unknown;
    },
  ) => TBinding | null | Promise<TBinding | null>;
  unbindPending?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      entry: TPendingEntry;
      binding: TBinding;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
    },
  ) => Promise<void> | void;
  clearPendingActions?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      entry: TPendingEntry;
      phase: "resolved" | "expired";
    },
  ) => Promise<void>;
};

// ─── Observe Adapter ───────────────────────────────────────────────

export type ChannelApprovalNativeObserveAdapter<
  TPreparedTarget = unknown,
  TPendingPayload = unknown,
  TPendingEntry = unknown,
> = {
  onDeliveryError?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      error: unknown;
      plannedTarget: ChannelApprovalNativePlannedTarget;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: TPendingPayload;
    },
  ) => void;
  onDuplicateSkipped?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      plannedTarget: ChannelApprovalNativePlannedTarget;
      preparedTarget: PreparedChannelNativeApprovalTarget<TPreparedTarget>;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: TPendingPayload;
    },
  ) => void;
  onDelivered?: (
    params: ChannelApprovalCapabilityHandlerContext & {
      plannedTarget: ChannelApprovalNativePlannedTarget;
      preparedTarget: PreparedChannelNativeApprovalTarget<TPreparedTarget>;
      request: ApprovalRequest;
      approvalKind: ChannelApprovalKind;
      view: PendingApprovalView;
      pendingPayload: TPendingPayload;
      entry: TPendingEntry;
    },
  ) => void;
};

// ─── Runtime Adapter (main interface) ──────────────────────────────

export type ChannelApprovalNativeRuntimeAdapter<
  TPendingPayload = unknown,
  TPreparedTarget = unknown,
  TPendingEntry = unknown,
  TBinding = unknown,
  TFinalPayload = unknown,
> = {
  eventKinds?: readonly ExecApprovalChannelRuntimeEventKind[];
  resolveApprovalKind?: (request: ApprovalRequest) => ChannelApprovalKind;
  availability: ChannelApprovalNativeAvailabilityAdapter;
  presentation: ChannelApprovalNativePresentationAdapter<
    TPendingPayload,
    TFinalPayload
  >;
  transport: ChannelApprovalNativeTransportAdapter<
    TPreparedTarget,
    TPendingEntry,
    TPendingPayload,
    TFinalPayload
  >;
  interactions?: ChannelApprovalNativeInteractionAdapter<
    TPendingEntry,
    TBinding
  >;
  observe?: ChannelApprovalNativeObserveAdapter;
};
