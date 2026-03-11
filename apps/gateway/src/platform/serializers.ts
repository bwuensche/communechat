// Shared serialization utilities for JSON responses
// Handles types that cannot be directly serialized by JSON.stringify (e.g., BigInt)

/**
 * Serialize a role object for JSON response.
 * Converts the permissions BigInt to a string since JSON.stringify cannot serialize BigInt.
 */
export function serializeRole<T extends { permissions: bigint }>(role: T) {
  return {
    ...role,
    permissions: role.permissions.toString(),
  };
}
