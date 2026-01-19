-- F035: Channel Read State for Unread Messages Separator
-- Tracks per-user read position in channels to show "NEW" separator

CREATE TABLE "channel_read_state" (
  "channel_id" uuid NOT NULL REFERENCES "channels"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "last_read_at" timestamp NOT NULL DEFAULT now(),
  "last_read_message_id" uuid REFERENCES "messages"("id") ON DELETE SET NULL,
  PRIMARY KEY("channel_id", "user_id")
);

-- Index for efficient lookup by user (for batch unread counts)
CREATE INDEX "idx_channel_read_state_user" ON "channel_read_state"("user_id");

-- Index for efficient lookup by channel (for analytics)
CREATE INDEX "idx_channel_read_state_channel" ON "channel_read_state"("channel_id");
