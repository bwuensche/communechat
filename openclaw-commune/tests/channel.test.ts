import { describe, it, expect } from "vitest";
import { communePlugin } from "../src/channel.js";

describe("communePlugin", () => {
  describe("agentPrompt", () => {
    const cfg = {};

    it("returns message tool hints", () => {
      const hints = communePlugin.agentPrompt?.messageToolHints?.({ cfg });
      expect(hints).toBeDefined();
      expect(hints!.length).toBeGreaterThan(0);
      expect(hints!.some((h) => h.includes("artifact"))).toBe(true);
    });

    it("returns message tool capabilities", () => {
      const caps = communePlugin.agentPrompt?.messageToolCapabilities?.({
        cfg,
      });
      expect(caps).toBeDefined();
      expect(caps).toContain("interactive");
      expect(caps).toContain("blocks");
      expect(caps).toContain("components");
    });

    it("returns extensive reaction guidance for Commune", () => {
      const guidance = communePlugin.agentPrompt?.reactionGuidance?.({ cfg });
      expect(guidance).toBeDefined();
      expect(guidance!.level).toBe("extensive");
      expect(guidance!.channelLabel).toBe("Commune");
    });
  });

  describe("actions", () => {
    it("describeMessageTool returns supported actions and capabilities", () => {
      const discovery = communePlugin.actions?.describeMessageTool({
        cfg: {},
      });
      expect(discovery).toBeDefined();
      expect(discovery!.actions).toContain("send");
      expect(discovery!.actions).toContain("reply");
      expect(discovery!.actions).toContain("edit");
      expect(discovery!.actions).toContain("react");
      expect(discovery!.actions).toContain("thread-create");
      expect(discovery!.actions).toContain("sendWithEffect");
      expect(discovery!.capabilities).toContain("blocks");
      expect(discovery!.capabilities).toContain("components");
      expect(discovery!.capabilities).toContain("interactive");
    });

    it("supportsAction returns true for supported actions", () => {
      expect(communePlugin.actions?.supportsAction?.({ action: "send" })).toBe(
        true,
      );
      expect(communePlugin.actions?.supportsAction?.({ action: "react" })).toBe(
        true,
      );
      expect(
        communePlugin.actions?.supportsAction?.({ action: "thread-create" }),
      ).toBe(true);
    });

    it("supportsAction returns false for unsupported actions", () => {
      expect(
        communePlugin.actions?.supportsAction?.({ action: "search" }),
      ).toBe(false);
      expect(
        communePlugin.actions?.supportsAction?.({ action: "list-pins" }),
      ).toBe(false);
    });
  });

  describe("conversationBindings", () => {
    it("declares conversation binding support", () => {
      expect(
        communePlugin.conversationBindings?.supportsCurrentConversationBinding,
      ).toBe(true);
    });
  });

  describe("meta", () => {
    it("has correct plugin ID and label", () => {
      expect(communePlugin.id).toBe("commune");
      expect(communePlugin.meta.label).toBe("Commune");
      expect(communePlugin.meta.aliases).toContain("cm");
    });
  });

  describe("capabilities", () => {
    it("declares all supported capabilities", () => {
      expect(communePlugin.capabilities.reactions).toBe(true);
      expect(communePlugin.capabilities.threads).toBe(true);
      expect(communePlugin.capabilities.media).toBe(true);
      expect(communePlugin.capabilities.effects).toBe(true);
      expect(communePlugin.capabilities.edit).toBe(true);
      expect(communePlugin.capabilities.blockStreaming).toBe(true);
    });
  });

  describe("approval", () => {
    it("has all three approval adapter layers wired", () => {
      expect(communePlugin.approval).toBeDefined();
      expect(communePlugin.approval!.delivery).toBeDefined();
      expect(communePlugin.approval!.render).toBeDefined();
      expect(communePlugin.approval!.native).toBeDefined();
    });

    it("render adapter has exec and plugin sub-sections", () => {
      expect(communePlugin.approval!.render!.exec).toBeDefined();
      expect(
        typeof communePlugin.approval!.render!.exec!.buildPendingPayload,
      ).toBe("function");
      expect(
        typeof communePlugin.approval!.render!.exec!.buildResolvedPayload,
      ).toBe("function");
      expect(communePlugin.approval!.render!.plugin).toBeDefined();
      expect(
        typeof communePlugin.approval!.render!.plugin!.buildPendingPayload,
      ).toBe("function");
    });
  });

  describe("outbound", () => {
    it("treats block text as visible output", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "block",
          text: "hello world",
        });
      expect(result).toBe(true);
    });

    it("does not treat tool text as visible", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "tool",
          text: "hello",
        });
      expect(result).toBe(false);
    });

    it("does not treat final text as visible", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "final",
          text: "hello",
        });
      expect(result).toBe(false);
    });

    it("does not treat empty block text as visible", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "block",
          text: "",
        });
      expect(result).toBe(false);
    });

    it("does not treat whitespace-only block text as visible", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "block",
          text: "   ",
        });
      expect(result).toBe(false);
    });

    it("does not treat undefined block text as visible", () => {
      const result =
        communePlugin.outbound?.shouldTreatDeliveredTextAsVisible?.({
          kind: "block",
        });
      expect(result).toBe(false);
    });
  });
});
