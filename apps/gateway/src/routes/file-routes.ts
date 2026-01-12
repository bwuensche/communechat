// File upload API routes (F009)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from '@commune/utils';

import {
  uploadFileToChannel,
  getFile,
  deleteFileRecord,
} from '../services/file-service';
import { authMiddleware } from '../middleware/auth-middleware';

const fileRoutes = new Hono();

// Note: Internal file endpoints are in internal-routes.ts (no auth)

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
