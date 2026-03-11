// Agent status update service (F038)
// Re-exports from the messages module where this service already lives.
// The agent-status-service was already migrated as part of the messages module.

export { setStatus, clearStatus } from "../messages/agent-status-service";
