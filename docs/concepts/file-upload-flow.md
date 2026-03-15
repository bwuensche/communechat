# Concept: File Upload Flow

## Overview

End-to-end flow for uploading files to channels, including validation, S3 storage, thumbnail generation, database linking, and attachment display. Supports images, documents, and archives with automatic image optimization.

**URL patterns:** Avatars and server icons are served through gateway proxy routes (`/api/v1/avatars/:userId`, `/api/v1/servers/:serverId/icon`) with aggressive caching. File attachments and sounds use presigned GET URLs with a 1-hour expiry.

## When to Use

- Users attaching files to messages (F009)
- Direct message attachments (F013)
- Server/channel icon uploads
- User avatar uploads

## How It Works

### Complete Upload Flow

```
┌──────────┐  1. Upload    ┌──────────┐  2. Validate   ┌──────────┐
│  Client  │──────────────▶│ Gateway  │───────────────▶│ Validate │
│          │               │          │                │ Type/Size│
└──────────┘               └──────────┘                └──────────┘
                                 │                            │
                                 │ 3. Permission Check        │
                                 ▼                            │
                           ┌──────────┐                      │
                           │ Check    │                      │
                           │ ATTACH_  │◀─────────────────────┘
                           │ FILES    │
                           └──────────┘
                                 │
                                 │ 4. Upload to S3
                                 ▼
                           ┌──────────┐
                           │   S3     │
                           │(SeaweedFS)│
                           └──────────┘
                                 │
                                 │ 5. Process Image
                                 ▼
                           ┌──────────┐
                           │ Get      │
                           │ Dimensions│
                           │ Generate │
                           │ Thumbnail│
                           └──────────┘
                                 │
                                 │ 6. Create DB Record
                                 ▼
                           ┌──────────┐
                           │PostgreSQL│
                           │ (files   │
                           │  table)  │
                           └──────────┘
                                 │
                                 │ 7. Return Attachment
                                 ▼
                           ┌──────────┐  8. Link to Message  ┌──────────┐
                           │  Client  │─────────────────────▶│ Create   │
                           │ (has     │                      │ Message  │
                           │  fileId) │                      │ +fileIds │
                           └──────────┘                      └──────────┘
```

### Phase 1: Upload File (Without Message)

Users upload files first, then attach them to messages. This enables:

- Parallel uploads while typing message
- Upload progress indication
- Ability to cancel uploads
- Retry failed uploads without losing message draft

```typescript
// Client: Upload file to channel
const formData = new FormData();
formData.append("file", fileBlob);

const response = await fetch(`/api/v1/channels/${channelId}/files`, {
  method: "POST",
  body: formData,
  headers: { Authorization: `Bearer ${token}` },
});

const { file } = await response.json();
// file = { id, filename, size, url, contentType, width?, height?, thumbnailUrl? }
```

**Gateway Processing**:

```typescript
// apps/gateway/src/routes/file-routes.ts
fileRoutes.post("/channels/:channelId/files", async (c) => {
  const userId = c.get("userId");
  const { channelId } = c.req.valid("param");

  // 1. Parse multipart form data
  const formData = await c.req.formData();
  const file = formData.get("file");

  if (!file || !(file instanceof File)) {
    return c.json({ code: "INVALID_INPUT", message: "No file provided" }, 400);
  }

  // 2. Upload and process
  const result = await uploadFileToChannel(channelId, userId, file);

  if (!result.ok) {
    // Handle errors: NOT_MEMBER, PERMISSION_DENIED, FILE_TOO_LARGE, etc.
    return c.json(
      { code: result.error.code, message: result.error.message },
      statusCode,
    );
  }

  // 3. Return attachment metadata
  return c.json({ file: result.value }, 201);
});
```

**Service Logic**:

```typescript
// apps/gateway/src/services/file-service.ts
export async function uploadFileToChannel(
  channelId: string,
  uploaderId: string,
  file: File,
): Promise<FileResult<Attachment>> {
  // 1. Get channel and check membership
  const { serverId } = await getChannelWithServer(channelId);

  // 2. Check ATTACH_FILES permission
  await checkAttachFilesPermission(uploaderId, serverId);

  // 3. Validate file (size, type)
  validateFile(file); // Throws if invalid

  // 4. Read file buffer
  const buffer = Buffer.from(await file.arrayBuffer());

  // 5. Generate S3 key
  const fileId = nanoid();
  const extension = getExtension(file.name, file.type);
  const s3Key = `files/${channelId}/${fileId}.${extension}`;

  // 6. Upload to S3
  await uploadToS3(buffer, s3Key, file.type);

  // 7. Process images: dimensions + thumbnail
  let width, height, thumbnailKey;
  if (isImage(file.type)) {
    const dimensions = await getImageDimensions(buffer);
    width = dimensions?.width;
    height = dimensions?.height;

    const thumbnail = await generateThumbnail(buffer);
    if (thumbnail) {
      thumbnailKey = `thumbnails/${channelId}/${fileId}.jpg`;
      await uploadToS3(thumbnail.buffer, thumbnailKey, "image/jpeg");
    }
  }

  // 8. Create database record
  const fileRecord = await db
    .insert(files)
    .values({
      uploaderId,
      channelId,
      filename: file.name,
      size: file.size,
      contentType: file.type,
      s3Key,
      width,
      height,
      thumbnailKey,
      // Note: messageId is NULL at this point
    })
    .returning();

  // 9. Return public attachment
  return { ok: true, value: fileToAttachment(fileRecord) };
}
```

### Phase 2: Link Files to Message

After uploading file(s), client sends message with file IDs:

```typescript
// Client: Send message with attachments
const response = await fetch(`/api/v1/channels/${channelId}/messages`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    content: "Check out these images!",
    fileIds: [file1.id, file2.id], // From previous uploads
  }),
});
```

**Message Creation with Files**:

```typescript
// apps/gateway/src/routes/message-routes.ts (proxies to chat service)
messageRoutes.post("/channels/:channelId/messages", async (c) => {
  const { content, fileIds } = await c.req.json();
  const userId = c.get("userId");

  // 1. Create message (via chat service)
  const message = await chatClient.createMessage({
    channelId,
    authorId: userId,
    content,
    fileIds, // Pass file IDs
  });

  // 2. Chat service links files to message (internal API)
  if (fileIds?.length > 0) {
    await fileClient.linkFilesToMessage(fileIds, message.id);
  }

  // 3. Return message with attachments
  return c.json({ message });
});
```

**Internal File Linking**:

```typescript
// apps/gateway/src/services/file-service.ts
export async function linkFilesToMessage(
  fileIds: string[],
  messageId: string,
): Promise<FileResult<Attachment[]>> {
  // Update files table: set messageId
  await db.update(files).set({ messageId }).where(inArray(files.id, fileIds));

  // Fetch and return updated files
  const updatedFiles = await db.query.files.findMany({
    where: inArray(files.id, fileIds),
  });

  return { ok: true, value: updatedFiles.map(fileToAttachment) };
}
```

### Phase 3: Display Attachments

Client fetches messages with attachments included:

```typescript
// Client: Fetch messages
const response = await fetch(`/api/v1/channels/${channelId}/messages?limit=50`);
const { messages } = await response.json();

// Each message has attachments array
messages.forEach((msg) => {
  msg.attachments?.forEach((file) => {
    // Display based on type
    if (file.contentType.startsWith("image/")) {
      // Show image with thumbnail
      showImage(file.thumbnailUrl || file.url, file.url);
    } else {
      // Show file icon + download link
      showFileLink(file.filename, file.url);
    }
  });
});
```

**Batch Attachment Loading** (N+1 Prevention):

```typescript
// apps/gateway/src/services/file-service.ts
export async function getAttachmentsForMessages(
  messageIds: string[],
): Promise<Map<string, Attachment[]>> {
  // Single query for all attachments
  const messageFiles = await db.query.files.findMany({
    where: inArray(files.messageId, messageIds),
  });

  // Group by message ID
  const result = new Map();
  for (const file of messageFiles) {
    const attachments = result.get(file.messageId) || [];
    attachments.push(fileToAttachment(file));
    result.set(file.messageId, attachments);
  }

  return result;
}
```

## File Validation

### Size Limits

```typescript
// apps/gateway/src/lib/s3.ts
export const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB

function validateFile(file: File) {
  if (file.size > MAX_FILE_SIZE) {
    throw new Error("File must be under 25MB");
  }
}
```

### Allowed Types

```typescript
export const ALLOWED_FILE_TYPES = [
  // Images
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",

  // Documents
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/x-ndjson",
  "text/yaml",
  "application/xml",
  "text/xml",

  // Archives
  "application/zip",
  "application/x-zip-compressed",
];

function validateFile(file: File) {
  if (!ALLOWED_FILE_TYPES.includes(file.type)) {
    throw new Error("Unsupported file type");
  }
}
```

## Image Processing

### Dimension Extraction

```typescript
// apps/gateway/src/lib/image.ts
import sharp from "sharp";

export async function getImageDimensions(
  buffer: Buffer,
): Promise<{ width: number; height: number } | null> {
  try {
    const metadata = await sharp(buffer).metadata();
    if (metadata.width && metadata.height) {
      return { width: metadata.width, height: metadata.height };
    }
  } catch (error) {
    console.error("Failed to get image dimensions:", error);
  }
  return null;
}
```

### Thumbnail Generation

```typescript
export async function generateThumbnail(
  buffer: Buffer,
): Promise<{ buffer: Buffer; width: number; height: number } | null> {
  try {
    const thumbnail = await sharp(buffer)
      .resize(400, 400, {
        fit: "inside", // Maintain aspect ratio
        withoutEnlargement: true, // Don't upscale small images
      })
      .jpeg({ quality: 80 }) // Convert to JPEG
      .toBuffer();

    const metadata = await sharp(thumbnail).metadata();

    return {
      buffer: thumbnail,
      width: metadata.width!,
      height: metadata.height!,
    };
  } catch (error) {
    console.error("Failed to generate thumbnail:", error);
    return null;
  }
}
```

## S3 Storage

### Upload to S3

```typescript
// apps/gateway/src/lib/s3.ts
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT || "http://localhost:8333",
  region: "us-east-1",
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY!,
    secretAccessKey: process.env.S3_SECRET_KEY!,
  },
  forcePathStyle: true, // Required for SeaweedFS
});

export async function uploadFile(
  buffer: Buffer,
  key: string,
  contentType: string,
): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET_FILES || "commune-files",
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );
}
```

### Generate Presigned URL

```typescript
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export async function getFileUrl(s3Key: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: process.env.S3_BUCKET_FILES || "commune-files",
    Key: s3Key,
  });
  return getSignedUrl(s3Client, command, { expiresIn: 3600 }); // 1 hour
}
```

## Security Considerations

### Permission Checks

```typescript
// Only members with ATTACH_FILES permission can upload
await checkAttachFilesPermission(userId, serverId);

// Only file owner or MANAGE_MESSAGES permission can delete
const isOwner = file.uploaderId === userId;
if (!isOwner) {
  await checkManageMessagesPermission(userId, serverId);
}
```

### File Type Validation

```typescript
// Server-side validation (don't trust client Content-Type)
import { fileTypeFromBuffer } from "file-type";

const detectedType = await fileTypeFromBuffer(buffer);
if (!ALLOWED_FILE_TYPES.includes(detectedType?.mime)) {
  throw new Error("Invalid file type detected");
}
```

### Virus Scanning (Future)

```typescript
// TODO: Integrate ClamAV or similar
export async function scanFile(buffer: Buffer): Promise<boolean> {
  // Return true if safe, false if virus detected
}
```

## Error Handling

```typescript
export type FileErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "FILE_NOT_FOUND"
  | "FILE_TOO_LARGE"
  | "INVALID_TYPE"
  | "UPLOAD_FAILED"
  | "NOT_OWNER";

// Return structured errors
return {
  ok: false,
  error: {
    code: "FILE_TOO_LARGE",
    message: "File must be under 25MB",
  },
};
```

## Client Implementation Example

```typescript
// React component for file upload
function MessageComposer() {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = e.target.files;
    if (!selectedFiles) return;

    setUploading(true);

    // Upload all files in parallel
    const uploads = Array.from(selectedFiles).map(async (file) => {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`/api/v1/channels/${channelId}/files`, {
        method: 'POST',
        body: formData,
      });

      const { file: attachment } = await response.json();
      return attachment;
    });

    const attachments = await Promise.all(uploads);
    setFiles([...files, ...attachments]);
    setUploading(false);
  }

  async function sendMessage() {
    await fetch(`/api/v1/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: messageText,
        fileIds: files.map(f => f.id),
      }),
    });

    setFiles([]);
    setMessageText('');
  }

  return (
    <div>
      <input type="file" multiple onChange={handleFileSelect} />
      {files.map(file => (
        <FilePreview key={file.id} file={file} onRemove={() => {...}} />
      ))}
      <button onClick={sendMessage} disabled={uploading}>
        Send
      </button>
    </div>
  );
}
```

## Related

- [F009: File Uploads](../features/f009-file-uploads.md) - Feature specification
- [Service Layer Pattern](service-layer.md) - Error handling patterns
- [Messaging Data Model](../architecture/data-model/messaging.md) - Files table schema
- [INTEGRATIONS.md](../architecture/INTEGRATIONS.md) - S3/SeaweedFS configuration
