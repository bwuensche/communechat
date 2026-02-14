# Feature: Custom Profile Pictures

**ID**: F034 | **Status**: ✅ Done | **Priority**: P1 | **Size**: S

## What

Users can upload custom profile pictures (avatars) to personalize their identity. Pictures are center-cropped to 256x256 and stored in S3 with automatic cleanup on deletion.

## Why

- Improves user identity and recognition in chat
- Makes the platform feel more personal and engaging
- Standard feature expected in modern communication platforms
- Builds on existing file upload infrastructure

## Acceptance Criteria

- [x] Users can upload profile pictures from account settings
- [x] Images are automatically resized to 256x256 (center-cropped)
- [x] Supported formats: PNG, JPEG, GIF
- [x] Max file size: 8MB
- [x] Preview shown before upload confirmation
- [x] Users can remove custom avatar to revert to default
- [x] Avatar URLs stored in user profile
- [x] Real-time avatar updates across UI when changed

## Implementation Summary

### Backend

**Auth Service Updates** (`apps/gateway/src/services/auth-service.ts`):

- `updateProfile()` - Updates displayName, customStatus, avatarUrl with validation
- Validates displayName (1-32 chars, no leading/trailing whitespace)
- Validates customStatus (max 128 chars)
- Validates avatarUrl (must be valid S3 URL or empty)

**Image Processing** (`apps/gateway/src/lib/image.ts`):

- `resizeAvatar()` - Center-crops and resizes images to 256x256 JPEG
- Uses sharp library for efficient processing
- Quality set to 90 for balanced size/quality

**S3 Library Updates** (`apps/gateway/src/lib/s3.ts`):

- `uploadUserAvatar()` - Uploads avatar to `avatars/{userId}.jpg`
- `deleteUserAvatar()` - Removes avatar from S3 with error handling
- `validateUserAvatar()` - Validates file type (PNG/JPEG/GIF) and size (max 8MB)
- Returns public URL for uploaded avatars

**REST API** (`apps/gateway/src/routes/user-routes.ts`):

```
PATCH  /api/v1/users/@me            → { user: User }
POST   /api/v1/users/@me/avatar     → { avatarUrl: string }
DELETE /api/v1/users/@me/avatar     → { success: true }
```

### Frontend

**AvatarUpload Component** (`apps/web/src/components/AvatarUpload/`):

- File picker with drag-drop support
- Live preview with current/new avatar side-by-side
- Upload button with loading state
- Remove button to delete custom avatar
- File validation (type, size) with user-friendly errors
- Uses design system tokens for consistent styling

**AccountTab Updates** (`apps/web/src/components/UserSettings/AccountTab.tsx`):

- New "Profile" section above "Password" section
- Integrated AvatarUpload component
- Display name and custom status editing
- Real-time validation feedback
- Success/error notifications

**Auth Store** (`apps/web/src/stores/auth.ts`):

- `updateProfile()` - Updates user profile (displayName, customStatus, avatarUrl)
- `uploadAvatar()` - Uploads avatar file and updates user
- `removeAvatar()` - Deletes avatar and updates user
- Loading states: `isUploadingAvatar`, `isUpdatingProfile`
- Optimistic updates for smooth UX

## Technical Approach

### Components Affected

| Component             | Change   | Details                                         |
| --------------------- | -------- | ----------------------------------------------- |
| apps/gateway/routes   | Modified | user-routes.ts (PATCH /@me, POST/DELETE avatar) |
| apps/gateway/services | Modified | auth-service.ts (updateProfile)                 |
| apps/gateway/lib      | Modified | image.ts (resizeAvatar)                         |
| apps/gateway/lib      | Modified | s3.ts (avatar upload/delete/validate)           |
| apps/web/components   | New      | AvatarUpload component                          |
| apps/web/components   | Modified | AccountTab (profile section)                    |
| apps/web/stores       | Modified | auth.ts (avatar actions, loading states)        |

### Interface Contract

```typescript
// REST API
PATCH  /api/v1/users/@me            → { user: User }
POST   /api/v1/users/@me/avatar     → { avatarUrl: string }
DELETE /api/v1/users/@me/avatar     → { success: boolean }

// PATCH /@me Request
interface UpdateProfileRequest {
  displayName?: string;    // 1-32 chars, trimmed
  customStatus?: string;   // max 128 chars
  avatarUrl?: string;      // S3 URL or empty to clear
}

// POST /@me/avatar Request (multipart/form-data)
// Body: avatar (File, max 8MB, PNG/JPEG/GIF)

// Response
interface UpdateProfileResponse {
  user: {
    id: string;
    username: string;
    displayName: string;
    customStatus: string;
    avatarUrl: string | null;
    // ...
  }
}

interface UploadAvatarResponse {
  avatarUrl: string;
}
```

### Data Changes

No database migrations required - uses existing `users.avatar_url` column from F001.

Avatar files stored in S3:

- **Path**: `avatars/{userId}.jpg`
- **Format**: JPEG (always, regardless of input format)
- **Size**: 256x256 pixels (center-cropped)
- **Access**: Public read

## Test Cases

| Scenario              | Given                      | When                 | Then                                        |
| --------------------- | -------------------------- | -------------------- | ------------------------------------------- |
| Upload valid image    | User has PNG < 8MB         | Uploads avatar       | Image resized, URL saved, preview updates   |
| Upload too large      | User has 10MB file         | Validation runs      | Error: file too large (max 8MB)             |
| Upload invalid type   | User uploads .txt          | Validation runs      | Error: unsupported file type                |
| Upload invalid format | User uploads corrupt image | Image processing     | Error: invalid image file                   |
| Remove avatar         | User has custom avatar     | Clicks remove        | Avatar deleted from S3, URL cleared         |
| Preview before upload | User selects file          | File loaded          | Shows preview with current/new side-by-side |
| Update display name   | User changes name          | Saves profile        | Display name updated across UI              |
| Concurrent upload     | User uploads twice quickly | Second upload starts | First upload cancelled, second proceeds     |

## Dependencies

- **Requires**: F009 (File Uploads) - Uses S3 infrastructure and image processing
- **Blocks**: None

## Decisions Made

1. **Always JPEG output** - Regardless of input format, avatars saved as JPEG for consistency and compression
2. **256x256 fixed size** - Center-cropped to square for uniform display across UI
3. **8MB limit** - Smaller than general file uploads (25MB) since avatars don't need high resolution
4. **Center crop** - Automatic center crop instead of requiring user to crop (simpler UX)
5. **Public S3 URLs** - Avatars publicly accessible for simplicity (no signed URLs needed)
6. **Single file per user** - Overwrite `avatars/{userId}.jpg` on new upload (no version history)
7. **Quality 90** - Balance between file size and visual quality for JPEG compression

## Phase 2 (Deferred)

- [ ] Avatar cropping tool (let users choose crop area)
- [ ] Avatar history (keep previous avatars)
- [ ] Animated GIF support (currently converts to static JPEG)
- [ ] WebP format support
- [ ] Multiple avatar sizes (thumbnail, full size)
- [ ] CDN caching headers for avatars
