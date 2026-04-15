// Shared utilities for Commune
// Note: server-only modules are NOT re-exported from this barrel so the web
// client (vite/browser) can import it safely. Node-only callers must import
// them directly via the package subpaths:
//   import { getRedis } from '@commune/utils/redis'
//   import { logger } from '@commune/utils/logger'
//   import { getClientPasswordHash } from '@commune/utils/password'   // uses node:crypto

export * from "./validation";
