# Feature: Link Previews

**ID**: F015 | **Status**: ✅ Done | **Priority**: P2 | **Size**: S

## What

When users share URLs in messages, the system automatically fetches OpenGraph/meta tag metadata (title, description, image, favicon) and displays a rich preview card below the message content. Works for both channel messages and direct messages.

## Why

- Enhances the user experience when sharing web content
- Provides context about linked content without leaving the chat
- Standard feature in modern messaging applications (Slack, Discord, Teams)
- Reduces need to click links just to see what they contain

## Acceptance Criteria

- [x] URLs in messages are automatically detected
- [x] OpenGraph metadata is fetched (title, description, image, site name)
- [x] Preview card displays below message content
- [x] Supports multiple URLs per message (max 5)
- [x] Fallback to `<title>` tag if no OpenGraph present
- [x] Favicon displayed for site identification
- [x] Cached previews (1hr TTL) to reduce external requests
- [x] Timeout handling (3s) to prevent slow message delivery
- [x] Works for both channel messages and DMs
- [x] Security: blocks localhost, private IPs, non-HTTP protocols
- [x] YouTube video previews with title, thumbnail, and channel name via oEmbed API
- [x] Video-specific card layout with 16:9 thumbnail and play button overlay

## Technical Approach

### Components Affected

| Component      | Change | Details                                                          |
| -------------- | ------ | ---------------------------------------------------------------- |
| packages/types | Modify | Add LinkPreview interface                                        |
| packages/db    | Modify | Add link_previews JSONB column to messages and dm_messages       |
| services/chat  | New    | link-preview-service.ts for URL extraction and OpenGraph parsing |
| services/chat  | Modify | message-service.ts, dm-service.ts to fetch previews              |
| apps/web       | New    | LinkPreviewCard component                                        |
| apps/web       | Modify | MessageItem, DMMessageItem to render previews                    |

### Interface Contract

```typescript
// Types
interface LinkPreview {
  url: string;                                           // Original URL
  title: string | null;                                  // og:title or <title>
  description: string | null;                            // og:description
  image: string | null;                                  // og:image URL
  siteName: string | null;                               // og:site_name
  favicon: string | null;                                // Favicon URL
  type: 'article' | 'video' | 'image' | 'rich' | 'link'; // Simplified og:type
  fetchedAt: number;                                     // Unix timestamp
}

// Service Functions
extractUrls(content: string): string[]                   // Extract URLs from message
fetchOpenGraph(url: string): Promise<LinkPreview | null> // Fetch single preview
getLinkPreviews(urls: string[]): Promise<LinkPreview[]>  // Batch fetch with caching
fetchPreviewsForMessage(content: string): Promise<LinkPreview[] | null>
```

### Data Changes

```sql
-- Migration 0004_add_link_previews.sql
ALTER TABLE messages ADD COLUMN IF NOT EXISTS link_previews JSONB;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS link_previews JSONB;
```

## Test Cases

| Scenario           | Given                 | When           | Then                                   |
| ------------------ | --------------------- | -------------- | -------------------------------------- |
| Single URL         | Message with one URL  | Message sent   | Preview card appears                   |
| Multiple URLs      | Message with 6 URLs   | Message sent   | First 5 get previews                   |
| No URLs            | Message without URLs  | Message sent   | No preview section                     |
| Invalid URL        | Malformed URL         | Message sent   | Gracefully ignored, message still sent |
| Slow fetch         | URL takes >3s         | Message sent   | Message sent without preview           |
| Cached URL         | Same URL sent twice   | Second message | Uses cached preview (no fetch)         |
| Localhost blocked  | http://localhost:3000 | Message sent   | URL blocked, no preview                |
| Private IP blocked | http://192.168.1.1    | Message sent   | URL blocked, no preview                |
| Missing OpenGraph  | Page without OG tags  | URL fetched    | Falls back to title tag                |
| Non-HTML content   | URL returns JSON      | URL fetched    | No preview generated                   |
| DM support         | URL in DM message     | Message sent   | Preview shown in DM                    |

## Implementation Notes

### URL Extraction

Uses regex pattern to find HTTP/HTTPS URLs:

```typescript
const URL_REGEX = /https?:\/\/[^\s<>\[\]{}|\\^`"]+/gi;
```

Security filtering applied before fetching:

- Blocks `localhost`, `127.0.0.1`, `0.0.0.0`
- Blocks private IP ranges (`10.x.x.x`, `192.168.x.x`, `172.16-31.x.x`)
- Only allows `http://` and `https://` protocols

### OpenGraph Parsing

Fetches HTML and extracts meta tags:

```typescript
// Priority: og:title > twitter:title > <title>
// Priority: og:description > twitter:description > meta[name="description"]
// Priority: og:image > twitter:image
```

Uses a regex-based parser (no DOM required for server-side):

```typescript
const getMetaContent = (html: string, property: string) => {
  const regex = new RegExp(
    `<meta[^>]*(?:property|name)=["']${property}["'][^>]*content=["']([^"']+)["']`,
    "i",
  );
  return html.match(regex)?.[1] || null;
};
```

### Caching Strategy

- Redis cache with 1-hour TTL
- Cache key format: `link-preview:${url}`
- Cache hit returns immediately without fetch
- Failed fetches are NOT cached (allows retry)

### YouTube / Video Previews

YouTube links are detected and fetched via the **YouTube oEmbed API** (`/oembed?url=...&format=json`), which is far more reliable than scraping OG tags from YouTube pages (YouTube often blocks bot user-agents).

- Supports standard (`youtube.com/watch?v=`), short (`youtu.be/`), embed, and shorts URL formats
- Falls back to predictable thumbnail URL (`img.youtube.com/vi/{id}/hqdefault.jpg`) if oEmbed fails
- Video previews get a distinct card layout: large 16:9 thumbnail with play button overlay, plus title and channel name below

### Frontend Component

`LinkPreviewCard` displays two layouts:

**Standard links** (`type !== "video"`):

- Favicon and site name in header
- Title (max 2 lines, truncated)
- Description (max 3 lines, truncated)
- Thumbnail image (80x80px, on the right if present)

**Video links** (`type === "video"`):

- Large 16:9 aspect-ratio thumbnail with centered play button overlay
- Play button turns red on hover
- Title, site name, and channel/author name below the thumbnail

Uses CSS Grid for layout with design system tokens.

## Files Created/Modified

**New Files:**

- `services/chat/src/services/link-preview-service.ts`
- `services/chat/src/services/link-preview-service.test.ts`
- `packages/db/migrations/0004_add_link_previews.sql`
- `apps/web/src/components/LinkPreviewCard/LinkPreviewCard.tsx`
- `apps/web/src/components/LinkPreviewCard/LinkPreviewCard.module.css`
- `apps/web/src/components/LinkPreviewCard/index.ts`

**Modified Files:**

- `packages/types/src/entities/index.ts` - Added LinkPreview interface
- `packages/db/src/schema.ts` - Added linkPreviews column to messages and dmMessages
- `services/chat/src/services/message-service.ts` - Integrated preview fetching
- `services/chat/src/services/dm-service.ts` - Integrated preview fetching
- `services/chat/src/lib/pubsub.ts` - Added linkPreviews to message events
- `apps/web/src/stores/messages.ts` - Added LinkPreview type
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Render previews
- `apps/web/src/components/DMMessageItem/DMMessageItem.tsx` - Render previews

---

## Security Considerations

| Risk                | Mitigation                                       |
| ------------------- | ------------------------------------------------ |
| SSRF attacks        | Block localhost, private IPs, non-HTTP protocols |
| Slow external sites | 3-second timeout per URL                         |
| Malicious content   | Only parse HTML, never execute JavaScript        |
| Rate limiting       | Redis caching reduces external requests          |
| Large responses     | Limit HTML fetch to first 100KB                  |

## Performance

| Metric                | Target | Actual     |
| --------------------- | ------ | ---------- |
| Preview fetch timeout | 3s max | 3000ms     |
| Cache TTL             | 1 hour | 3600s      |
| Max URLs per message  | 5      | Configured |
| Max HTML size         | 100KB  | Truncated  |
