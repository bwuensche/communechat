import { withContext } from "@commune/utils/logger";
import { nanoid } from "nanoid";
import type { Context, Next } from "hono";

export async function requestContextMiddleware(c: Context, next: Next) {
  const requestId = c.req.header("X-Request-Id") || nanoid(12);
  c.header("X-Request-Id", requestId);
  await withContext({ requestId }, () => next());
}
