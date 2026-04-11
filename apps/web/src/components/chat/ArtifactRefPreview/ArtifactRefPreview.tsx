// ArtifactRefPreview — compact inline cards for artifact references in messages (F058)

import { useCallback } from "react";
import type { ArtifactRef } from "@commune/types";
import { useArtifactStore } from "../../../stores/artifacts";
import styles from "./ArtifactRefPreview.module.css";

interface ArtifactRefPreviewProps {
  artifactRefs: ArtifactRef[];
  onView: (id: string) => void;
}

export function ArtifactRefPreview({
  artifactRefs,
  onView,
}: ArtifactRefPreviewProps) {
  if (!artifactRefs || artifactRefs.length === 0) return null;

  return (
    <div
      className={styles.container}
      role="list"
      aria-label="Referenced artifacts"
    >
      {artifactRefs.map((ref) => (
        <ArtifactRefCard key={ref.id} artifactRef={ref} onView={onView} />
      ))}
    </div>
  );
}

interface ArtifactRefCardProps {
  artifactRef: ArtifactRef;
  onView: (id: string) => void;
}

function ArtifactRefCard({ artifactRef, onView }: ArtifactRefCardProps) {
  const createdAt = new Date(artifactRef.createdAt);
  const dateStr = createdAt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

  const handleClick = useCallback(() => {
    onView(artifactRef.id);
  }, [artifactRef.id, onView]);

  return (
    <button
      type="button"
      className={styles.card}
      role="listitem"
      aria-label={`Open artifact: ${artifactRef.title}`}
      onClick={handleClick}
    >
      <div className={styles.cardHeader}>
        <span
          className={`${styles.typeTag} ${styles[`tag_${artifactRef.type}`]}`}
        >
          {artifactRef.type}
        </span>
        <span className={styles.cardTitle}>{artifactRef.title}</span>
        <span className={styles.openIcon} aria-hidden="true">
          <OpenArrowIcon />
        </span>
      </div>

      {artifactRef.summary && (
        <p className={styles.cardSummary}>{artifactRef.summary}</p>
      )}

      <div className={styles.cardFooter}>
        <span className={styles.footerDate}>{dateStr}</span>
      </div>
    </button>
  );
}

// Convenience hook-wired version used from MessageItem
export function ArtifactRefPreviewConnected({
  artifactRefs,
}: {
  artifactRefs: ArtifactRef[];
}) {
  const selectArtifact = useArtifactStore((s) => s.selectArtifact);
  const getArtifact = useArtifactStore((s) => s.getArtifact);

  const handleView = useCallback(
    async (id: string) => {
      try {
        const artifact = await getArtifact(id);
        selectArtifact(artifact);
      } catch (error) {
        console.error("Failed to load artifact for preview:", error);
      }
    },
    [getArtifact, selectArtifact],
  );

  return <ArtifactRefPreview artifactRefs={artifactRefs} onView={handleView} />;
}

function OpenArrowIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17L17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}
