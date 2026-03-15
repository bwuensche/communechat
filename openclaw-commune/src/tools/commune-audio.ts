/**
 * Tool: commune_play_sound
 *
 * Play a sound from the server soundboard, or upload a new sound and play it.
 */
import type {
  PluginAPI,
  ToolDefinition,
  ToolResult,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime } from "../runtime.js";
import { getDefaultAccountId } from "../threading.js";

export function communePlaySound(api: PluginAPI): ToolDefinition {
  return {
    name: "commune_play_sound",
    description:
      "Play a sound in a Commune channel. Either play an existing sound " +
      "by ID, or upload a new sound from a URL and play it.",
    parameters: {
      channelId: {
        type: "string",
        description: "The channel ID to play the sound in",
        required: true,
      },
      soundId: {
        type: "string",
        description:
          "ID of an existing soundboard sound. Provide this OR upload, not both.",
      },
      upload: {
        type: "object",
        description:
          "Upload a new sound: { name: string, audioUrl: string }. " +
          "The audio will be fetched and uploaded to the server soundboard.",
      },
    },

    async execute(params: Record<string, unknown>): Promise<ToolResult> {
      try {
        const channelId = params.channelId as string | undefined;
        let soundId = params.soundId as string | undefined;
        const upload = params.upload as
          | { name?: string; audioUrl?: string }
          | undefined;

        if (!channelId) {
          return { success: false, error: "channelId is required" };
        }

        if (!soundId && !upload) {
          return {
            success: false,
            error: "Either soundId or upload must be provided",
          };
        }

        const runtime = getCommuneRuntime(api);
        const accountId = getDefaultAccountId(runtime);

        // If uploading, fetch the audio and upload to soundboard
        if (upload) {
          if (!upload.name || !upload.audioUrl) {
            return {
              success: false,
              error: "upload requires both name and audioUrl",
            };
          }

          // Fetch the audio file
          const audioRes = await fetch(upload.audioUrl);
          if (!audioRes.ok) {
            return {
              success: false,
              error: `Failed to fetch audio from ${upload.audioUrl}: ${audioRes.status}`,
            };
          }

          const audioBlob = await audioRes.blob();
          const formData = new FormData();
          formData.append("name", upload.name);
          formData.append("file", audioBlob, `${upload.name}.mp3`);

          // We need the serverId to upload — get it from the channel info.
          // For now, look it up from cache if available.
          // The serverId should be passed in params in a real scenario;
          // we attempt to find it from server cache.
          const serverId = params.serverId as string | undefined;
          if (!serverId) {
            return {
              success: false,
              error:
                "serverId is required when uploading sounds (pass it alongside upload)",
            };
          }

          const uploadRes = await runtime.http.upload(
            accountId,
            `servers/${serverId}/soundboard/upload`,
            formData,
          );

          if (!uploadRes.ok) {
            const err = await uploadRes.text();
            return {
              success: false,
              error: `Failed to upload sound: ${uploadRes.status} ${err}`,
            };
          }

          const uploaded = (await uploadRes.json()) as { id: string };
          soundId = uploaded.id;
        }

        // Play the sound via WebSocket
        const ws = runtime.ws.get(accountId);
        if (!ws) {
          return {
            success: false,
            error: `No WebSocket connection for account ${accountId}`,
          };
        }

        ws.send(
          JSON.stringify({
            type: "sound:play",
            channelId,
            soundId,
          }),
        );

        return {
          success: true,
          data: { soundId, channelId },
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
