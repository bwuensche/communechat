/**
 * Tool: commune_play_sound
 *
 * Play a sound from the server soundboard, or upload a new sound and play it.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime, validateUrl, safeFetch } from "../runtime.js";
import { getDefaultAccountId } from "../threading.js";

/**
 * Maximum upload size: 25 MB.
 */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function communePlaySound(api: PluginAPI): AgentToolDefinition {
  return {
    name: "commune_play_sound",
    description:
      "Play a sound in a Commune channel. Either play an existing sound " +
      "by ID, or upload a new sound from a URL and play it.",
    parameters: Type.Object({
      channelId: Type.String({
        description: "The channel ID to play the sound in",
      }),
      serverId: Type.Optional(
        Type.String({
          description: "The server ID (required when uploading a new sound)",
        }),
      ),
      soundId: Type.Optional(
        Type.String({
          description:
            "ID of an existing soundboard sound. Provide this OR upload, not both.",
        }),
      ),
      upload: Type.Optional(
        Type.Object(
          {
            name: Type.String({ description: "Name for the uploaded sound" }),
            audioUrl: Type.String({
              description:
                "URL to fetch the audio file from (http/https only, max 25MB)",
            }),
          },
          {
            description:
              "Upload a new sound. The audio will be fetched and uploaded to the server soundboard.",
          },
        ),
      ),
    }),

    async execute(
      _id: string,
      params: Record<string, unknown>,
    ): Promise<AgentToolResult> {
      try {
        const channelId = params.channelId as string;
        let soundId = params.soundId as string | undefined;
        const upload = params.upload as
          | { name?: string; audioUrl?: string }
          | undefined;

        if (!channelId) {
          return {
            content: [{ type: "text", text: "Error: channelId is required" }],
          };
        }

        if (!soundId && !upload) {
          return {
            content: [
              {
                type: "text",
                text: "Error: Either soundId or upload must be provided",
              },
            ],
          };
        }

        const runtime = getCommuneRuntime();
        const accountId = getDefaultAccountId(runtime);

        // If uploading, fetch the audio and upload to soundboard
        if (upload) {
          if (!upload.name || !upload.audioUrl) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: upload requires both name and audioUrl",
                },
              ],
            };
          }

          // SSRF protection: validate the URL before fetching (throws on invalid)
          try {
            validateUrl(upload.audioUrl);
          } catch (e) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: ${e instanceof Error ? e.message : String(e)}`,
                },
              ],
            };
          }

          // Fetch the audio file via safeFetch: validates every redirect target
          // so a 302 to 127.0.0.1 / RFC-1918 can't smuggle an SSRF past us.
          const audioRes = await safeFetch(upload.audioUrl);
          if (!audioRes.ok) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Failed to fetch audio: HTTP ${audioRes.status}`,
                },
              ],
            };
          }

          // Content-Type validation — only audio/* MIME types are accepted
          const contentType = audioRes.headers.get("content-type") ?? "";
          if (!contentType.startsWith("audio/")) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Remote resource is not an audio file (Content-Type: ${contentType})`,
                },
              ],
            };
          }

          // Content-Length pre-check to reject oversized files before buffering
          const contentLength = audioRes.headers.get("content-length");
          if (contentLength && parseInt(contentLength, 10) > MAX_UPLOAD_BYTES) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Audio file too large. Maximum size is 25MB, got ${Math.round(parseInt(contentLength, 10) / (1024 * 1024))}MB`,
                },
              ],
            };
          }

          // Stream with a byte counter to enforce the limit even when
          // Content-Length is absent or incorrect
          let audioBlob: Blob;
          if (audioRes.body) {
            const reader = audioRes.body.getReader();
            const chunks: Uint8Array[] = [];
            let totalBytes = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_UPLOAD_BYTES) {
                await reader.cancel();
                return {
                  content: [
                    {
                      type: "text",
                      text: "Error: Audio file exceeds the 25MB limit",
                    },
                  ],
                };
              }
              chunks.push(value);
            }
            audioBlob = new Blob(chunks as BlobPart[], { type: contentType });
          } else {
            // Fallback for environments without streaming support
            audioBlob = await audioRes.blob();
            if (audioBlob.size > MAX_UPLOAD_BYTES) {
              return {
                content: [
                  {
                    type: "text",
                    text: `Error: Audio file too large. Maximum size is 25MB, got ${Math.round(audioBlob.size / (1024 * 1024))}MB`,
                  },
                ],
              };
            }
          }

          const formData = new FormData();
          formData.append("name", upload.name);
          formData.append("file", audioBlob, `${upload.name}.mp3`);

          const serverId = params.serverId as string | undefined;
          if (!serverId) {
            return {
              content: [
                {
                  type: "text",
                  text: "Error: serverId is required when uploading sounds",
                },
              ],
            };
          }

          const uploadRes = await runtime.http.upload(
            accountId,
            `servers/${encodeURIComponent(serverId)}/sounds`,
            formData,
          );

          if (!uploadRes.ok) {
            const err = await uploadRes.text();
            return {
              content: [
                {
                  type: "text",
                  text: `Error: Failed to upload sound: ${uploadRes.status} ${err}`,
                },
              ],
            };
          }

          const uploaded = (await uploadRes.json()) as {
            sound?: { id: string };
            id?: string;
          };
          soundId = uploaded.sound?.id ?? uploaded.id;
        }

        // Play the sound via WebSocket
        const ws = runtime.ws.get(accountId);
        if (!ws) {
          return {
            content: [
              {
                type: "text",
                text: `Error: No WebSocket connection for account ${accountId}`,
              },
            ],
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
          content: [
            {
              type: "text",
              text: `Sound played: ${soundId} in channel ${channelId}`,
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  };
}
