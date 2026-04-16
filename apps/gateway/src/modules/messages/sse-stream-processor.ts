// SSE stream processor for GenUI component streaming (F050)
// Receives NDJSON events from agent request body, manages streaming state,
// publishes WS events via Redis pub/sub, and finalizes messages.

import * as streamService from "./stream-service";
import { publishMessageEvent } from "../../platform/pubsub";
import { validateComponents } from "./component-validation";
import { getLogger } from "@commune/utils/logger";
import type {
  ComponentMessage,
  ComponentBlock, // used in final cast to ComponentMessage.blocks
  ContainerStyle,
} from "@commune/types";

const log = getLogger(["commune", "gateway", "sse"]);

const THROTTLE_INTERVAL_MS = 50;

interface SSEEvent {
  event: string;
  data?: Record<string, unknown>;
}

// A block being built up from streaming deltas — starts as a partial skeleton
type StreamingBlock = Record<string, unknown> & { type: string };

interface StreamState {
  streamId: string | null;
  messageId: string | null;
  channelId: string;
  serverId: string | null;
  userId: string;
  components: ComponentMessage | null;
  blocks: StreamingBlock[];
  finalized: boolean;
}

// In-memory throttle timers for block updates (per streamId:blockIndex)
const blockThrottleTimers = new Map<string, NodeJS.Timeout>();
const pendingBlockPublish = new Map<
  string,
  {
    serverId: string;
    channelId: string;
    messageId: string;
    index: number;
    block: Record<string, unknown> & { type: string };
  }
>();

/**
 * Schedule a throttled block streaming update publish.
 * At most one publish per THROTTLE_INTERVAL_MS per block.
 */
function scheduleBlockUpdate(
  key: string,
  data: {
    serverId: string;
    channelId: string;
    messageId: string;
    index: number;
    block: Record<string, unknown> & { type: string };
  },
): void {
  pendingBlockPublish.set(key, data);

  if (!blockThrottleTimers.has(key)) {
    // Publish immediately for the first delta
    flushBlockUpdate(key);

    const timer = setInterval(() => {
      const pending = pendingBlockPublish.get(key);
      if (pending) {
        publishMessageEvent(pending.serverId, {
          type: "message:streaming:block",
          channelId: pending.channelId,
          messageId: pending.messageId,
          index: pending.index,
          block: pending.block,
          status: "streaming",
        }).catch((error) =>
          log.error("Failed to publish block update", { error }),
        );
        pendingBlockPublish.delete(key);
      } else {
        clearInterval(timer);
        blockThrottleTimers.delete(key);
      }
    }, THROTTLE_INTERVAL_MS);

    blockThrottleTimers.set(key, timer);
  }
}

/**
 * Flush any pending throttled block update immediately.
 */
function flushBlockUpdate(key: string): void {
  const pending = pendingBlockPublish.get(key);
  if (pending) {
    publishMessageEvent(pending.serverId, {
      type: "message:streaming:block",
      channelId: pending.channelId,
      messageId: pending.messageId,
      index: pending.index,
      block: pending.block,
      status: "streaming",
    }).catch((error) => log.error("Failed to publish block update", { error }));
    pendingBlockPublish.delete(key);
  }

  const timer = blockThrottleTimers.get(key);
  if (timer) {
    clearInterval(timer);
    blockThrottleTimers.delete(key);
  }
}

/**
 * Clean up all throttle timers for a stream.
 */
function cleanupThrottleTimers(streamId: string): void {
  for (const [key, timer] of blockThrottleTimers) {
    if (key.startsWith(`${streamId}:`)) {
      clearInterval(timer);
      blockThrottleTimers.delete(key);
      pendingBlockPublish.delete(key);
    }
  }
}

/**
 * Process an SSE stream of NDJSON events from an agent.
 * Reads the request body line by line, dispatches each event, and sends acks back.
 */
export async function processSSEStream(
  channelId: string,
  userId: string,
  body: ReadableStream<Uint8Array>,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  const state: StreamState = {
    streamId: null,
    messageId: null,
    channelId,
    serverId: null,
    userId,
    components: null,
    blocks: [],
    finalized: false,
  };

  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Process complete lines (NDJSON)
      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);

        if (line.length === 0) continue;

        let event: SSEEvent;
        try {
          event = JSON.parse(line) as SSEEvent;
        } catch {
          onError(`Invalid JSON: ${line.slice(0, 100)}`);
          continue;
        }

        if (!event.event || typeof event.event !== "string") {
          onError("Missing event field");
          continue;
        }

        await handleEvent(state, event, onAck, onError);

        if (state.finalized) return;
      }
    }

    // If stream ended without explicit stream:end, finalize gracefully
    if (!state.finalized && state.streamId) {
      await handleStreamEnd(state, onAck, onError);
    }
  } catch (error) {
    log.error("SSE stream processing error", { error });
    // Try to finalize with whatever we have
    if (!state.finalized && state.streamId) {
      await handleStreamError(state, onAck);
    }
  } finally {
    if (state.streamId) {
      cleanupThrottleTimers(state.streamId);
    }
  }
}

/**
 * Dispatch a single SSE event to its handler.
 */
async function handleEvent(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  switch (event.event) {
    case "stream:start":
      await handleStreamStart(state, event, onAck, onError);
      break;
    case "text:delta":
      await handleTextDelta(state, event, onAck, onError);
      break;
    case "component:start":
      await handleComponentStart(state, event, onAck, onError);
      break;
    case "block:add":
      await handleBlockAdd(state, event, onAck, onError);
      break;
    case "block:delta":
      await handleBlockDelta(state, event, onAck, onError);
      break;
    case "block:end":
      await handleBlockEnd(state, event, onAck, onError);
      break;
    case "component:end":
      handleComponentEnd(state, onAck);
      break;
    case "stream:end":
      await handleStreamEnd(state, onAck, onError);
      break;
    case "stream:error":
      await handleStreamError(state, onAck);
      break;
    default:
      onError(`Unknown event: ${event.event}`);
  }
}

/**
 * stream:start - Create the streaming message via existing startStream.
 */
async function handleStreamStart(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (state.streamId) {
    onError("Stream already started");
    return;
  }

  const result = await streamService.startStream(state.channelId, state.userId);
  if (!result.ok) {
    onError(result.error.message);
    state.finalized = true;
    return;
  }

  state.streamId = result.value.streamId;
  state.messageId = result.value.messageId;

  // Get serverId from Redis stream state (set by startStream)
  const { getRedis } = await import("@commune/utils/redis");
  const redis = getRedis();
  const streamData = await redis.hgetall(`stream:${state.streamId}`);
  state.serverId = streamData?.serverId || null;

  onAck("stream:started", {
    streamId: state.streamId,
    messageId: state.messageId,
  });
}

/**
 * text:delta - Append text content via existing appendToStream.
 */
async function handleTextDelta(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!state.streamId) {
    onError("Stream not started");
    return;
  }

  const content = (event.data?.delta ?? event.data?.content) as
    | string
    | undefined;
  if (typeof content !== "string") {
    onError("text:delta requires data.delta string");
    return;
  }

  const result = await streamService.appendToStream(
    state.streamId,
    state.userId,
    content,
  );
  if (!result.ok) {
    onError(result.error.message);
    return;
  }

  // No ack for text deltas (high frequency, acks would be wasteful)
}

/**
 * component:start - Initialize component structure, publish WS event.
 */
async function handleComponentStart(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!state.streamId || !state.messageId || !state.serverId) {
    onError("Stream not started");
    return;
  }

  const container = event.data?.container as ContainerStyle | undefined;
  const text = event.data?.text as string | undefined;

  state.components = {
    blocks: [],
    ...(container ? { container } : {}),
    ...(text ? { text } : {}),
  };
  state.blocks = [];

  await publishMessageEvent(state.serverId, {
    type: "message:streaming:component:start",
    channelId: state.channelId,
    messageId: state.messageId,
    ...(container ? { container } : {}),
    ...(text ? { text } : {}),
  });

  onAck("component:started");
}

/**
 * block:add - Initialize a new block skeleton.
 */
async function handleBlockAdd(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!state.streamId || !state.messageId || !state.serverId) {
    onError("Stream not started");
    return;
  }
  if (!state.components) {
    onError("component:start must precede block:add");
    return;
  }

  const blockType = event.data?.type as string | undefined;
  if (!blockType) {
    onError("block:add requires data.type");
    return;
  }

  const block: StreamingBlock = {
    ...(event.data || {}),
    type: blockType,
  };
  const index = state.blocks.length;
  state.blocks.push(block);

  await publishMessageEvent(state.serverId, {
    type: "message:streaming:block",
    channelId: state.channelId,
    messageId: state.messageId,
    index,
    block,
    status: "streaming",
  });

  onAck("block:added", { index });
}

/**
 * block:delta - Update a field on the current block, throttled publish.
 */
async function handleBlockDelta(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!state.streamId || !state.messageId || !state.serverId) {
    onError("Stream not started");
    return;
  }

  const index =
    event.data?.index !== undefined
      ? (event.data.index as number)
      : state.blocks.length - 1;

  if (index < 0 || index >= state.blocks.length) {
    onError(`Invalid block index: ${index}`);
    return;
  }

  const field = event.data?.field as string | undefined;
  const value = event.data?.value;

  if (!field) {
    onError("block:delta requires data.field");
    return;
  }

  // eslint-disable-next-line security/detect-object-injection -- numeric loop index, bounds-checked above
  const block = state.blocks[index]!;

  // Guard against prototype pollution: only allow writes to own properties
  // that already exist on the block (field comes from agent-controlled SSE data).
  if (!Object.hasOwn(block, field)) {
    onError(`block:delta field "${field}" is not a valid block property`);
    return;
  }

  // For string fields, support appending (delta behavior)
  if (
    event.data?.append === true &&
    typeof value === "string" &&
    // eslint-disable-next-line security/detect-object-injection -- own-property confirmed by Object.hasOwn guard above
    typeof block[field] === "string"
  ) {
    // eslint-disable-next-line security/detect-object-injection -- own-property confirmed by Object.hasOwn guard above
    block[field] = (block[field] as string) + value;
  } else {
    // eslint-disable-next-line security/detect-object-injection -- own-property confirmed by Object.hasOwn guard above
    block[field] = value;
  }

  // Throttled publish
  const throttleKey = `${state.streamId}:${index}`;
  scheduleBlockUpdate(throttleKey, {
    serverId: state.serverId,
    channelId: state.channelId,
    messageId: state.messageId,
    index,
    block,
  });

  // No ack for deltas (high frequency)
}

/**
 * block:end - Mark block complete, validate, publish final state.
 */
async function handleBlockEnd(
  state: StreamState,
  event: SSEEvent,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!state.streamId || !state.messageId || !state.serverId) {
    onError("Stream not started");
    return;
  }

  const index =
    event.data?.index !== undefined
      ? (event.data.index as number)
      : state.blocks.length - 1;

  if (index < 0 || index >= state.blocks.length) {
    onError(`Invalid block index: ${index}`);
    return;
  }

  // Flush any pending throttled update for this block
  const throttleKey = `${state.streamId}:${index}`;
  flushBlockUpdate(throttleKey);

  // eslint-disable-next-line security/detect-object-injection -- numeric index, bounds-checked above
  const block = state.blocks[index]!;

  // Publish final block state with complete status
  await publishMessageEvent(state.serverId, {
    type: "message:streaming:block",
    channelId: state.channelId,
    messageId: state.messageId,
    index,
    block,
    status: "complete",
  });

  onAck("block:ended", { index });
}

/**
 * component:end - Finalize the component structure from accumulated blocks.
 */
function handleComponentEnd(
  state: StreamState,
  onAck: (event: string, data?: Record<string, unknown>) => void,
): void {
  if (state.components) {
    state.components.blocks = state.blocks as unknown as ComponentBlock[];
  }
  onAck("component:ended");
}

/**
 * stream:end - Finalize the message with accumulated content and components.
 */
async function handleStreamEnd(
  state: StreamState,
  onAck: (event: string, data?: Record<string, unknown>) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (state.finalized) return;
  state.finalized = true;

  if (!state.streamId) {
    onError("Stream not started");
    return;
  }

  // Clean up throttle timers before finalizing
  cleanupThrottleTimers(state.streamId);

  // Validate components if present
  let validatedComponents: ComponentMessage | undefined;
  if (state.components && state.components.blocks.length > 0) {
    const validation = validateComponents(state.components);
    if (!validation.ok) {
      log.warn(
        "SSE stream component validation failed, saving without components",
        {
          errors: validation.errors,
        },
      );
      // Still finalize, just without components
    } else {
      validatedComponents = state.components;
    }
  }

  const result = await streamService.endStream(
    state.streamId,
    state.userId,
    validatedComponents,
  );

  if (!result.ok) {
    onError(result.error.message);
    return;
  }

  onAck("stream:ended", { messageId: result.value.messageId });
}

/**
 * stream:error - Finalize with whatever content accumulated so far.
 */
async function handleStreamError(
  state: StreamState,
  onAck: (event: string, data?: Record<string, unknown>) => void,
): Promise<void> {
  if (state.finalized) return;
  state.finalized = true;

  if (!state.streamId) {
    onAck("stream:error:ack");
    return;
  }

  cleanupThrottleTimers(state.streamId);

  // End stream with whatever we have (endStream handles partial content)
  const result = await streamService.endStream(state.streamId, state.userId);

  onAck("stream:error:ack", {
    messageId: result.ok ? result.value.messageId : undefined,
  });
}
