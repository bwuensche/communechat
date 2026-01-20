// Message and thread factories for creating test data

import { testDb } from "../db";
import {
  messages,
  threads,
  type MessageRecord,
  type ThreadRecord,
} from "@commune/db";
import { eq } from "drizzle-orm";

// Counter for unique content
let messageCounter = 0;

export interface CreateTestMessageOptions {
  channelId: string;
  authorId: string;
  content?: string;
  threadId?: string | null;
  // F036: Mention support
  mentionsUserIds?: string[];
  mentionsEveryone?: boolean;
}

/**
 * Create a test message in a channel
 */
export async function createTestMessage(
  options: CreateTestMessageOptions,
): Promise<MessageRecord> {
  messageCounter++;

  const content = options.content ?? `Test message ${messageCounter}`;

  const [message] = await testDb
    .insert(messages)
    .values({
      channelId: options.channelId,
      authorId: options.authorId,
      content,
      threadId: options.threadId ?? null,
      // F036: Include mention data if provided
      mentionsUserIds: options.mentionsUserIds ?? [],
      mentionsEveryone: options.mentionsEveryone ?? false,
    })
    .returning();

  if (!message) {
    throw new Error("Failed to create test message");
  }

  return message;
}

export interface CreateTestThreadOptions {
  channelId: string;
  parentMessageId: string;
  creatorId: string;
  name?: string | null;
  initialReplyContent?: string;
}

export interface CreateTestThreadResult {
  thread: ThreadRecord;
  parentMessage: MessageRecord;
  firstReply?: MessageRecord;
}

/**
 * Create a test thread from a message
 */
export async function createTestThread(
  options: CreateTestThreadOptions,
): Promise<CreateTestThreadResult> {
  // Get the parent message
  const parentMessage = await testDb.query.messages.findFirst({
    where: eq(messages.id, options.parentMessageId),
  });

  if (!parentMessage) {
    throw new Error("Parent message not found");
  }

  // Create the thread
  const [thread] = await testDb
    .insert(threads)
    .values({
      channelId: options.channelId,
      parentMessageId: options.parentMessageId,
      creatorId: options.creatorId,
      name: options.name ?? null,
      replyCount: options.initialReplyContent ? 1 : 0,
    })
    .returning();

  if (!thread) {
    throw new Error("Failed to create test thread");
  }

  let firstReply: MessageRecord | undefined;

  // Create initial reply if content provided
  if (options.initialReplyContent) {
    firstReply = await createTestMessage({
      channelId: options.channelId,
      authorId: options.creatorId,
      content: options.initialReplyContent,
      threadId: thread.id,
    });

    // Update thread with last reply info
    await testDb
      .update(threads)
      .set({
        lastReplyAt: firstReply.createdAt,
        lastReplyAuthorId: options.creatorId,
      })
      .where(eq(threads.id, thread.id));
  }

  return {
    thread,
    parentMessage,
    firstReply,
  };
}

/**
 * Create a message and immediately create a thread from it
 */
export async function createTestMessageWithThread(options: {
  channelId: string;
  authorId: string;
  messageContent?: string;
  threadName?: string | null;
  initialReplyContent?: string;
}): Promise<CreateTestThreadResult> {
  // Create the parent message
  const parentMessage = await createTestMessage({
    channelId: options.channelId,
    authorId: options.authorId,
    content: options.messageContent,
  });

  // Create a thread from it
  return createTestThread({
    channelId: options.channelId,
    parentMessageId: parentMessage.id,
    creatorId: options.authorId,
    name: options.threadName,
    initialReplyContent: options.initialReplyContent,
  });
}

/**
 * Create multiple test messages
 */
export async function createTestMessages(
  count: number,
  options: Omit<CreateTestMessageOptions, "content">,
): Promise<MessageRecord[]> {
  const results: MessageRecord[] = [];

  for (let i = 0; i < count; i++) {
    const message = await createTestMessage(options);
    results.push(message);
  }

  return results;
}

/**
 * Reset counters (call between test suites if needed)
 */
export function resetMessageCounters(): void {
  messageCounter = 0;
}
