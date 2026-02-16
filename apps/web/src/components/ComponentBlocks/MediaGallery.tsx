import type { MediaGalleryBlock } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface MediaGalleryProps {
  block: MediaGalleryBlock;
}

export function MediaGallery({ block }: MediaGalleryProps) {
  return (
    <div className={styles.mediaGallery}>
      {block.items.map((item, i) => (
        <div key={i} className={styles.mediaItem}>
          <img
            src={item.url}
            alt={item.alt || item.title || ""}
            className={styles.mediaImage}
            loading="lazy"
          />
        </div>
      ))}
    </div>
  );
}
