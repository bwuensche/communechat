// Internal API routes (no authentication - called by other services)
// These endpoints are for service-to-service communication only

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from '@commune/utils';

import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from '../services/file-service';

const internalRoutes = new Hono();

// Schema for link request
const linkFilesSchema = z.object({
  fileIds: z.array(z.string().uuid()),
  messageId: z.string().uuid(),
});

// POST /api/v1/internal/files/link - Link files to a message
internalRoutes.post(
  '/files/link',
  zValidator('json', linkFilesSchema),
  async (c) => {
    const { fileIds, messageId } = c.req.valid('json');

    if (fileIds.length === 0) {
      return c.json({ ok: true, value: [] });
    }

    const result = await linkFilesToMessage(fileIds, messageId);

    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, 500);
    }

    return c.json({ ok: true, value: result.value });
  }
);

// GET /api/v1/internal/files/batch - Get attachments for multiple messages
internalRoutes.get('/files/batch', async (c) => {
  const idsParam = c.req.query('ids');

  if (!idsParam) {
    return c.json({ ok: true, value: {} });
  }

  const messageIds = idsParam.split(',').filter((id) => id.length > 0);

  if (messageIds.length === 0) {
    return c.json({ ok: true, value: {} });
  }

  const result = await getAttachmentsForMessages(messageIds);

  // Convert Map to object for JSON serialization
  const obj: Record<string, unknown> = {};
  for (const [key, value] of result.entries()) {
    obj[key] = value;
  }

  return c.json({ ok: true, value: obj });
});

export { internalRoutes };
