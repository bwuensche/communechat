// HTTP client for calling Gateway's file service
// Chat Service uses this to link files to messages and get attachment data

const GATEWAY_URL = process.env.GATEWAY_URL || "http://localhost:3000";
const INTERNAL_API_KEY =
  process.env.INTERNAL_API_KEY || "development-internal-key";

export interface FileServiceResult<T> {
  ok: boolean;
  value?: T;
  error?: {
    code: string;
    message: string;
  };
}

export interface Attachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  contentType: string;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
}

/**
 * Link files to a message (called after message creation)
 */
export async function linkFilesToMessage(
  fileIds: string[],
  messageId: string,
): Promise<FileServiceResult<Attachment[]>> {
  try {
    const response = await fetch(`${GATEWAY_URL}/api/v1/internal/files/link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Api-Key": INTERNAL_API_KEY,
      },
      body: JSON.stringify({ fileIds, messageId }),
    });

    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: "FILE_SERVICE_ERROR",
          message: `File service returned ${response.status}`,
        },
      };
    }

    return (await response.json()) as FileServiceResult<Attachment[]>;
  } catch (error) {
    console.error("Error calling file service:", error);
    return {
      ok: false,
      error: {
        code: "FILE_SERVICE_UNAVAILABLE",
        message: "File service is temporarily unavailable",
      },
    };
  }
}

/**
 * Get attachments for multiple messages (batch loading for performance)
 */
export async function getAttachmentsForMessages(
  messageIds: string[],
): Promise<Map<string, Attachment[]>> {
  if (messageIds.length === 0) {
    return new Map();
  }

  try {
    const response = await fetch(
      `${GATEWAY_URL}/api/v1/internal/files/batch?ids=${messageIds.join(",")}`,
      {
        headers: {
          "X-Internal-Api-Key": INTERNAL_API_KEY,
        },
      },
    );

    if (!response.ok) {
      console.error(`File service error: ${response.status}`);
      return new Map();
    }

    const data = (await response.json()) as {
      ok: boolean;
      value?: Record<string, Attachment[]>;
    };
    if (data.ok && data.value) {
      // Convert object to Map
      const map = new Map<string, Attachment[]>();
      for (const [key, value] of Object.entries(data.value)) {
        map.set(key, value);
      }
      return map;
    }

    return new Map();
  } catch (error) {
    console.error("Error calling file service:", error);
    return new Map();
  }
}
