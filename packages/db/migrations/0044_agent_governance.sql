-- F060: Agent governance — agent-to-conversation binding table for OpenClaw

CREATE TABLE agent_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('channel', 'thread', 'dm')),
  target_id UUID NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  require_mention_override BOOLEAN,
  created_by_id UUID NOT NULL REFERENCES actors(id),
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);

-- One binding per agent per target within a server
CREATE UNIQUE INDEX idx_agent_bindings_unique
  ON agent_bindings(server_id, agent_id, target_id);

-- List all bindings in a server
CREATE INDEX idx_agent_bindings_server
  ON agent_bindings(server_id);

-- Find all agents bound to a given target
CREATE INDEX idx_agent_bindings_target
  ON agent_bindings(target_type, target_id);

-- Find all bindings for an agent
CREATE INDEX idx_agent_bindings_agent
  ON agent_bindings(agent_id);
