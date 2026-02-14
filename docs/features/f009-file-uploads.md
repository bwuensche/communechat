# Feature: File Uploads

**ID**: F009 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Users can attach and upload files to their messages. Images display inline with thumbnails, other files show as download links with file type icons.

## Why

- Essential for sharing screenshots, documents, and media
- Images inline make chat more visual and engaging
- Avoids need for external file sharing services

## Acceptance Criteria

- [x] Users can attach files to messages (drag-drop, paste, or picker)
- [x] Images display inline with auto-generated thumbnails
- [x] Max file size: 25MB (flat limit for MVP)
- [x] Supported formats: images (png, jpg, gif, webp), documents (pdf, txt, md, json, jsonl, yaml, xml), archives (zip)
- [x] Files stored in S3/MinIO with public URLs
- [ ] Files have virus/malware scanning before storage (deferred to Phase 2)
- [ ] NSFW image detection with spoiler blur (deferred to Phase 2)
- [x] Original filename preserved, but stored with UUID

## Implementation Summary

### Backend

**Files Table** (`packages/db/src/schema.ts`):

- `files` table with id, uploaderId, channelId, messageId, filename, size, contentType, s3Key, width, height, thumbnailKey

**File Service** (`apps/gateway/src/services/file-service.ts`):

- `uploadFileToChannel()` - validates ATTACH_FILES permission, uploads to S3, generates thumbnail for images
- `getFile()` - returns file with URL, validates membership
- `deleteFileRecord()` - owner or MANAGE_MESSAGES permission required
- `linkFilesToMessage()` - associates uploaded files with message after creation
- `getAttachmentsForMessages()` - batch loads attachments to avoid N+1
- `deleteMessageAttachments()` - cleans up S3 objects and DB records when a message is deleted

**Image Processing** (`apps/gateway/src/lib/image.ts`):

- `generateThumbnail()` - resizes images to max 400px using sharp
- `getImageDimensions()` - extracts width/height from image buffer

**REST API** (`apps/gateway/src/routes/file-routes.ts`):

```
POST   /api/v1/channels/:channelId/files   → { file: Attachment }
GET    /api/v1/files/:id                    → redirect to URL
DELETE /api/v1/files/:id                    → { success: true }
```

### Frontend

**FileUploader** (`apps/web/src/components/FileUploader/`):

- Drag-drop zone with overlay
- Hidden file input with picker button
- Paste handler for images
- Staged file previews before send
- File validation (size, type)

**AttachmentPreview** (`apps/web/src/components/AttachmentPreview/`):

- Grid layout for multiple attachments
- Image thumbnails with lightbox on click
- File icons for documents/archives
- File size display
- Download link

**MessageComposer** updates:

- Integrated FileUploader component
- `sendMessageWithFiles()` - uploads files first, then sends message with fileIds

**MessageItem** updates:

- Renders AttachmentPreview for messages with attachments

**Messages Store** (`apps/web/src/stores/messages.ts`):

- `Attachment` interface added to `Message` type
- `uploadFile()` - uploads single file to channel
- `sendMessageWithFiles()` - uploads files and sends message together
- `uploadingFiles` state for progress tracking

## Technical Approach

### Components Affected

| Component             | Change   | Details                                  |
| --------------------- | -------- | ---------------------------------------- |
| apps/gateway/routes   | New      | file-routes.ts                           |
| apps/gateway/services | New      | file-service.ts                          |
| apps/gateway/lib      | New      | image.ts                                 |
| apps/gateway/lib      | Modified | s3.ts (generic upload)                   |
| apps/gateway/lib      | Modified | permissions.ts (ATTACH_FILES check)      |
| packages/db/schema    | New      | files table                              |
| packages/utils        | Modified | validation.ts (fileIds in createMessage) |
| apps/web/components   | New      | FileUploader, AttachmentPreview          |
| apps/web/components   | Modified | MessageComposer, MessageItem             |
| apps/web/stores       | Modified | messages.ts (attachments support)        |
| packages/types        | New      | Attachment, FileEntity types             |

### Interface Contract

```typescript
// REST API
POST   /api/v1/channels/:channelId/files  → { file: Attachment }
GET    /api/v1/files/:id                   → redirect to file URL
DELETE /api/v1/files/:id                   → { success: boolean }

// Request (multipart/form-data)
// Body: file (File)

// Response
interface Attachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  contentType: string;
  width?: number;      // For images
  height?: number;     // For images
  thumbnailUrl?: string;  // For images
}

// Message with attachments
interface Message {
  id: string;
  content: string;
  attachments?: Attachment[];
  // ...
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
CREATE INDEX idx_files_uploader ON files(uploader_id);
```

## Test Cases

| Scenario           | Given                     | When             | Then                                 |
| ------------------ | ------------------------- | ---------------- | ------------------------------------ |
| Image upload       | User attaches image       | Upload completes | Thumbnail generated, displays inline |
| Large file         | 30MB file, 25MB limit     | User uploads     | Error: file too large                |
| Invalid type       | User uploads .exe         | Validation       | Error: unsupported file type         |
| Permission check   | User without ATTACH_FILES | Uploads file     | Error: permission denied             |
| Delete own file    | File owner                | Deletes file     | File removed from S3 and DB          |
| Delete others file | User with MANAGE_MESSAGES | Deletes file     | File removed                         |
| Msg delete cleanup | Message with attachments  | Message deleted  | Attachments cleaned from S3 and DB   |
| Download           | User clicks file          | Clicks download  | Opens file URL                       |
| Batch load         | Message list              | Fetch messages   | Attachments loaded in single query   |

## Dependencies

- **Requires**: F004 (Real-time Messaging) - attachments belong to messages
- **Blocks**: None

## Decisions Made

1. **Flat 25MB limit** - No tiered limits for MVP, boosted server limits deferred
2. **Public URLs** - Using public S3 URLs instead of signed URLs for simplicity
3. **Sharp for thumbnails** - Using sharp library for image processing (400px max)
4. **No virus scanning** - Deferred to Phase 2
5. **No NSFW detection** - Deferred to Phase 2

## Phase 2 (Deferred)

- [ ] PDF thumbnail generation
- [ ] Video file support with preview
- [ ] Virus/malware scanning
- [ ] NSFW detection with spoiler blur
- [ ] Server boost for 100MB limit
- [x] File cleanup on message deletion (immediate + periodic backfill job)
