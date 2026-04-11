// LiveKit Webhook Routes
// Receives and processes LiveKit webhook events

import { Hono } from "hono";
import { verifyLiveKitWebhook } from "../../platform/livekit-webhook";
import { markPublic } from "../../platform/auth-gate";
import {
  handleParticipantLeft,
  handleParticipantJoined,
  handleRoomFinished,
} from "./webhook-service";

/**
 * Receive and process webhook events from the LiveKit server.
 * Authentication is via JWT signature in the Authorization header, not user auth.
 * Handles participant_joined, participant_left, room_finished, room_started,
 * and track events. Cleans up voice channel state on participant disconnect
 * and room closure. Always returns 200 to prevent LiveKit retries.
 * @param {string} header.Authorization - LiveKit webhook JWT signature
 * @returns {200} { ok: true } on success, or { ok: true, warning: string } on handler error
 * @throws {401} Webhook signature verification failed
 */
const livekitWebhookRoutes = new Hono().post(
  "/livekit",
  markPublic(),
  async (c) => {
    // Get raw body for signature verification
    const body = await c.req.text();
    const authHeader = c.req.header("Authorization") ?? null;

    // Verify webhook signature
    const result = await verifyLiveKitWebhook(authHeader, body);

    if (!result.ok || !result.event) {
      console.warn(`[livekit-webhook] Verification failed: ${result.error}`);
      return c.json({ error: result.error }, 401);
    }

    const event = result.event;
    const eventType = event.event;
    const roomName = event.room?.name; // This is the channelId
    const participantIdentity = event.participant?.identity; // This is the userId
    const participantName = event.participant?.name; // This is the username

    console.log(
      `[livekit-webhook] Received event: ${eventType} room=${roomName}`,
    );

    try {
      switch (eventType) {
        case "participant_left":
          if (roomName && participantIdentity) {
            await handleParticipantLeft(roomName, participantIdentity);
          } else {
            console.warn(
              "[livekit-webhook] participant_left missing room or participant info",
            );
          }
          break;

        case "participant_joined":
          if (roomName && participantIdentity && participantName) {
            await handleParticipantJoined(
              roomName,
              participantIdentity,
              participantName,
            );
          }
          break;

        case "room_finished":
          if (roomName) {
            await handleRoomFinished(roomName);
          } else {
            console.warn("[livekit-webhook] room_finished missing room info");
          }
          break;

        case "room_started":
          console.log(`[livekit-webhook] Room started: ${roomName}`);
          // No action needed
          break;

        case "track_published":
        case "track_unpublished":
          // Track events are handled by LiveKit client SDK directly
          console.log(
            `[livekit-webhook] Track event: ${eventType} room=${roomName}`,
          );
          break;

        default:
          console.log(`[livekit-webhook] Unhandled event type: ${eventType}`);
      }

      return c.json({ ok: true });
    } catch (error) {
      console.error(`[livekit-webhook] Error handling ${eventType}:`, error);
      // Return 200 to prevent LiveKit from retrying - we've logged the error
      return c.json({ ok: true, warning: "Handler error logged" });
    }
  },
);

export { livekitWebhookRoutes };
