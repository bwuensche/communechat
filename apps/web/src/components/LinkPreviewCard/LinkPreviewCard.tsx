// Link preview card component (F015)
// Displays rich preview for URLs in messages

import { useState } from 'react';
import type { LinkPreview } from '@commune/types';
import styles from './LinkPreviewCard.module.css';

interface LinkPreviewCardProps {
  preview: LinkPreview;
}

export function LinkPreviewCard({ preview }: LinkPreviewCardProps) {
  const [imageError, setImageError] = useState(false);
  const [faviconError, setFaviconError] = useState(false);

  const hasImage = preview.image && !imageError && preview.type !== 'link';

  // Get hostname for display if no site name
  const getHostname = (url: string): string => {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${styles.card} ${hasImage ? styles.withImage : ''}`}
    >
      {/* Site info */}
      <div className={styles.siteInfo}>
        {preview.favicon && !faviconError && (
          <img
            src={preview.favicon}
            alt=""
            className={styles.favicon}
            onError={() => setFaviconError(true)}
          />
        )}
        <span className={styles.siteName}>
          {preview.siteName || getHostname(preview.url)}
        </span>
      </div>

      {/* Content */}
      <div className={styles.content}>
        {preview.title && <h4 className={styles.title}>{preview.title}</h4>}
        {preview.description && (
          <p className={styles.description}>{preview.description}</p>
        )}
      </div>

      {/* Image */}
      {hasImage && (
        <div className={styles.imageWrapper}>
          <img
            src={preview.image!}
            alt={preview.title || ''}
            className={styles.image}
            loading="lazy"
            onError={() => setImageError(true)}
          />
        </div>
      )}
    </a>
  );
}

// Container for multiple previews
interface LinkPreviewsProps {
  previews: LinkPreview[];
}

export function LinkPreviews({ previews }: LinkPreviewsProps) {
  if (!previews || previews.length === 0) return null;

  return (
    <div className={styles.container}>
      {previews.map((preview, index) => (
        <LinkPreviewCard key={`${preview.url}-${index}`} preview={preview} />
      ))}
    </div>
  );
}

export default LinkPreviewCard;
