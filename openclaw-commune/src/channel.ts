/**
 * Commune Channel Plugin — Wires all adapters together into a ChannelPlugin.
 */
import type {
  PluginAPI,
  ChannelPlugin,
  ChannelPluginCapabilities,
  SendOptions,
  SendResult,
  StreamOptions,
  StreamHandle,
  CreateThreadOptions,
  ReplyToThreadOptions,
  ThreadResult,
  ReactionOptions,
  EditMessageOptions,
  DirectoryParams,
  Peer,
  Group,
  InboundMessage,
} from "./types/plugin-sdk.js";
import { resolveConfig, type CommunePluginConfig } from "./config.js";
import { getCommuneRuntime } from "./runtime.js";
import { connectGateway, disconnectGateway } from "./gateway.js";
import { sendText, sendMedia } from "./outbound.js";
import { createThread, replyToThread } from "./threading.js";
import { startStream } from "./streaming.js";
import { self, listPeers, listGroups } from "./directory.js";
import {
  addReaction,
  removeReaction,
  editMessage,
  deleteMessage,
  pinMessage,
  unpinMessage,
} from "./actions.js";

export function createCommuneChannel(api: PluginAPI): ChannelPlugin {
  const pluginConfig = resolveConfig(api);
  const messageHandlers: Array<(msg: InboundMessage) => void> = [];

  const capabilities: ChannelPluginCapabilities = {
    text: true,
    media: true,
    threads: true,
    reactions: true,
    streaming: true,
    genui: pluginConfig.enableGenui,
    voice: pluginConfig.enableVoice,
    artifacts: pluginConfig.enableArtifacts,
    effects: pluginConfig.enableEffects,
  };

  return {
    id: "commune",
    meta: {
      name: "Commune",
      description:
        "Connect to Commune community servers, channels, DMs, and threads",
      icon: "commune",
    },
    capabilities,

    // ─── Lifecycle ──────────────────────────────────────────
    async connect(accountId: string) {
      const runtime = getCommuneRuntime(api);
      await connectGateway(runtime, accountId, (msg) => {
        for (const handler of messageHandlers) {
          handler(msg);
        }
      });
    },

    async disconnect(accountId: string) {
      const runtime = getCommuneRuntime(api);
      await disconnectGateway(runtime, accountId);
    },

    // ─── Outbound ───────────────────────────────────────────
    async sendText(options: SendOptions): Promise<SendResult> {
      const runtime = getCommuneRuntime(api);
      return sendText(runtime, options);
    },

    async sendMedia(
      options: SendOptions & { files: File[] },
    ): Promise<SendResult> {
      const runtime = getCommuneRuntime(api);
      return sendMedia(runtime, options);
    },

    // ─── Streaming ──────────────────────────────────────────
    async startStream(options: StreamOptions): Promise<StreamHandle> {
      const runtime = getCommuneRuntime(api);
      return startStream(runtime, options, pluginConfig);
    },

    // ─── Threading ──────────────────────────────────────────
    async createThread(options: CreateThreadOptions): Promise<ThreadResult> {
      const runtime = getCommuneRuntime(api);
      return createThread(runtime, options);
    },

    async replyToThread(options: ReplyToThreadOptions): Promise<SendResult> {
      const runtime = getCommuneRuntime(api);
      return replyToThread(runtime, options);
    },

    // ─── Directory ──────────────────────────────────────────
    async self(accountId: string): Promise<Peer> {
      const runtime = getCommuneRuntime(api);
      return self(runtime, accountId);
    },

    async listPeers(params: DirectoryParams): Promise<Peer[]> {
      const runtime = getCommuneRuntime(api);
      return listPeers(runtime, api, params);
    },

    async listGroups(params: DirectoryParams): Promise<Group[]> {
      const runtime = getCommuneRuntime(api);
      return listGroups(runtime, api, params);
    },

    // ─── Actions ────────────────────────────────────────────
    async addReaction(options: ReactionOptions) {
      const runtime = getCommuneRuntime(api);
      return addReaction(runtime, options);
    },

    async removeReaction(options: ReactionOptions) {
      const runtime = getCommuneRuntime(api);
      return removeReaction(runtime, options);
    },

    async editMessage(options: EditMessageOptions) {
      const runtime = getCommuneRuntime(api);
      return editMessage(runtime, options);
    },

    async deleteMessage(messageId: string) {
      const runtime = getCommuneRuntime(api);
      return deleteMessage(runtime, messageId);
    },

    async pinMessage(messageId: string) {
      const runtime = getCommuneRuntime(api);
      return pinMessage(runtime, messageId);
    },

    async unpinMessage(messageId: string) {
      const runtime = getCommuneRuntime(api);
      return unpinMessage(runtime, messageId);
    },

    // ─── Events ─────────────────────────────────────────────
    onMessage(handler: (msg: InboundMessage) => void) {
      messageHandlers.push(handler);
    },
  };
}
