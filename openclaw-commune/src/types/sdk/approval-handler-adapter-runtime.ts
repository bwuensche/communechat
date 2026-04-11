/**
 * SDK type shim for openclaw/plugin-sdk/approval-handler-adapter-runtime.
 * Re-exports the types needed for the lazy adapter factory pattern.
 */
export type {
  ChannelApprovalNativeRuntimeAdapter,
  ChannelApprovalNativeAvailabilityAdapter,
  ExecApprovalChannelRuntimeEventKind,
} from "./approval-handler-runtime.js";

export const CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY =
  "approval.native";

/**
 * Type-only declaration of createLazyChannelApprovalNativeRuntimeAdapter.
 * At runtime, this is provided by the OpenClaw SDK.
 * During development, the Commune plugin implements the adapter directly.
 */
export declare function createLazyChannelApprovalNativeRuntimeAdapter<
  TPendingPayload = unknown,
  TPreparedTarget = unknown,
  TPendingEntry = unknown,
  TBinding = unknown,
  TFinalPayload = unknown,
>(params: {
  load: () => Promise<
    import("./approval-handler-runtime.js").ChannelApprovalNativeRuntimeAdapter<
      TPendingPayload,
      TPreparedTarget,
      TPendingEntry,
      TBinding,
      TFinalPayload
    >
  >;
  isConfigured: import("./approval-handler-runtime.js").ChannelApprovalNativeAvailabilityAdapter["isConfigured"];
  shouldHandle: import("./approval-handler-runtime.js").ChannelApprovalNativeAvailabilityAdapter["shouldHandle"];
  eventKinds?: readonly import("./approval-handler-runtime.js").ExecApprovalChannelRuntimeEventKind[];
  resolveApprovalKind?: import("./approval-handler-runtime.js").ChannelApprovalNativeRuntimeAdapter["resolveApprovalKind"];
}): import("./approval-handler-runtime.js").ChannelApprovalNativeRuntimeAdapter<
  TPendingPayload,
  TPreparedTarget,
  TPendingEntry,
  TBinding,
  TFinalPayload
>;
