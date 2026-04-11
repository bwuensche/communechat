-- F058: Message ↔ Artifact reference junction table
-- Links messages to artifacts they reference, with positional ordering.
-- CASCADE on both FKs: deleting a message or artifact removes the reference.

CREATE TABLE message_artifact_refs (
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  artifact_id UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, artifact_id)
);

-- Reverse lookup index: find all messages referencing a given artifact
-- Also used by CASCADE deletes on artifact_id FK
CREATE INDEX idx_message_artifact_refs_artifact
  ON message_artifact_refs(artifact_id);
