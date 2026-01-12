// File upload API routes (F009)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from '@commune/utils';

import {
  uploadFileToChannel,
  getFile,
  deleteFileRecord,
  linkFilesToMessage,
  getAttachmentsForMessages,
} from '../services/file-service';
import { authMiddleware } from '../middleware/auth-middleware';

const fileRoutes = new Hono();

// ============ Internal endpoints (no auth - called by Chat Service) ============

// Schema for link request
const linkFilesSchema = z.object({
  fileIds: z.array(z.string().uuid()),
  messageId: z.string().uuid(),
});

// POST /api/v1/files/internal/files/link - Link files to a message
fileRoutes.post(
  '/files/internal/files/link',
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

// GET /api/v1/files/internal/files/batch - Get attachments for multiple messages
fileRoutes.get('/files/internal/files/batch', async (c) => {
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

// ============ Public endpoints (require authentication) ============
fileRoutes.use('/channels/*', authMiddleware);
fileRoutes.use('/files/:fileId', authMiddleware);

// Schema for upload request params
const uploadParamsSchema = z.object({
  channelId: z.string().uuid(),
});

// ============ File routes ============

// POST /api/v1/channels/:channelId/files - Upload a file to a channel
fileRoutes.post(
  '/channels/:channelId/files',
  zValidator('param', uploadParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { channelId } = c.req.valid('param');

    // Parse multipart form data
    const formData = await c.req.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof File)) {
      return c.json(
        { code: 'INVALID_INPUT', message: 'No file provided' },
        400
      );
    }

    const result = await uploadFileToChannel(channelId, userId, file);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : code === 'FILE_TOO_LARGE'
          ? 413
          : code === 'INVALID_TYPE'
          ? 400
          : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ file: result.value }, 201);
  }
);

// GET /api/v1/files/:fileId - Get file info
fileRoutes.get('/files/:fileId', async (c) => {
  const userId = c.get('userId');
  const fileId = c.req.param('fileId');

  const result = await getFile(fileId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'FILE_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ file: result.value });
});

// DELETE /api/v1/files/:fileId - Delete a file
fileRoutes.delete('/files/:fileId', async (c) => {
  const userId = c.get('userId');
  const fileId = c.req.param('fileId');

  const result = await deleteFileRecord(fileId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'PERMISSION_DENIED'
        ? 403
        : code === 'NOT_OWNER'
        ? 403
        : code === 'FILE_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

export { fileRoutes };
