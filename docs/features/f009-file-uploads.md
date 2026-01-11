# Feature: File Uploads

**ID**: F009 | **Status**: ⏸️ Blocked (needs F004) | **Priority**: P0 | **Size**: M

## What

Users can attach and upload files to their messages. Images display inline with thumbnails, other files show as download links with file type icons.

## Why

- Essential for sharing screenshots, documents, and media
- Images inline make chat more visual and engaging
- Avoids need for external file sharing services

## Acceptance Criteria

- [ ] Users can attach files to messages (drag-drop, paste, or picker)
- [ ] Images display inline with auto-generated thumbnails
- [ ] Max file size: 25MB for regular users, 100MB for boosted servers
- [ ] Supported formats: images (png, jpg, gif, webp), documents (pdf, txt), archives (zip)
- [ ] Files stored in S3/MinIO with signed URLs for access
- [ ] Files have virus/malware scanning before storage
- [ ] NSFW image detection with spoiler blur (optional)
- [ ] Original filename preserved, but stored with UUID

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| apps/gateway/routes | New | files-routes.ts |
| apps/gateway/services | New | file-service.ts |
| packages/db/schema | New | files table |
| apps/web/components | New | FileUploader, FilePreview, ImageViewer |
| apps/web/stores | Modify | messages.ts to include attachments |
| packages/types | New | File, Attachment types |

### Interface Contract

```typescript
// REST API
POST   /files/upload          → { fileId: string; url: string }
GET    /files/:id             → redirect to signed URL
DELETE /files/:id             → { success: boolean }

// Request (multipart/form-data)
interface FileUploadRequest {
  file: File;
  channelId: string;
  messageNonce?: string;  // For optimistic uploads
}

// Response
interface UploadedFile {
  id: string;
  filename: string;
  size: number;
  contentType: string;
  url: string;
  thumbnailUrl?: string;  // For images
  width?: number;
  height?: number;
}

// Message with attachments
interface Message {
  id: string;
  content: string;
  attachments: Attachment[];
  // ...
}

interface Attachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  contentType: string;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
}
```

### Data Changes

```sql
CREATE TABLE files (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id  UUID NOT NULL REFERENCES users(id),
  channel_id   UUID REFERENCES channels(id) ON DELETE SET NULL,
  message_id   UUID REFERENCES messages(id) ON DELETE SET NULL,
  filename     VARCHAR(255) NOT NULL,
  size         BIGINT NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  s3_key       VARCHAR(255) NOT NULL,
  width        INTEGER,
  height       INTEGER,
  thumbnail_key VARCHAR(255),
  created_at   TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_files_message ON files(message_id);
CREATE INDEX idx_files_channel ON files(channel_id);
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Image upload | User attaches image | Upload completes | Thumbnail generated, displays inline |
| Large file | 50MB file, 25MB limit | User uploads | Error: file too large |
| Invalid type | User uploads .exe | Validation | Error: unsupported file type |
| Delete message | Message with attachment | Delete message | File soft-deleted, purged later |
| Download | User clicks file | Clicks download | Receives file via signed URL |

## Dependencies

- **Requires**: F004 (Real-time Messaging) - attachments belong to messages
- **Blocks**: None

## Open Questions

- [ ] Should we generate thumbnails for PDFs? (Suggestion: Phase 2)
- [ ] Video file support? (Suggestion: Yes, with preview thumbnail)
- [ ] Retention period for files in deleted messages? (Suggestion: 30 days)
