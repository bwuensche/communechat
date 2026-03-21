import styles from "./Skeleton.module.css";

interface SkeletonBlockProps {
  type: string;
}

function ShimmerBar({ style }: { style?: React.CSSProperties }) {
  return <div className={styles.shimmerBar} style={style} />;
}

function SkeletonText() {
  return (
    <div className={styles.skeletonText}>
      <ShimmerBar />
      <ShimmerBar />
      <ShimmerBar />
    </div>
  );
}

function SkeletonSection() {
  return (
    <div className={styles.skeletonSection}>
      <div className={styles.skeletonSectionContent}>
        <ShimmerBar style={{ width: "80%" }} />
        <ShimmerBar style={{ width: "60%" }} />
      </div>
      <ShimmerBar style={{ width: 64, height: 64, flexShrink: 0 }} />
    </div>
  );
}

function SkeletonActions() {
  return (
    <div className={styles.skeletonActions}>
      <ShimmerBar
        style={{ width: 80, height: 32, borderRadius: "var(--radius-default)" }}
      />
      <ShimmerBar
        style={{ width: 80, height: 32, borderRadius: "var(--radius-default)" }}
      />
    </div>
  );
}

function SkeletonTable() {
  return (
    <div className={styles.skeletonTable}>
      <div className={styles.skeletonTableRow}>
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
      </div>
      <div className={styles.skeletonTableRow}>
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
        <ShimmerBar style={{ flex: 1, height: "1.5em" }} />
      </div>
    </div>
  );
}

function SkeletonCode() {
  return (
    <div className={styles.skeletonCode}>
      <ShimmerBar
        style={{ height: 80, borderRadius: "var(--radius-default)" }}
      />
    </div>
  );
}

function SkeletonMedia() {
  return (
    <div className={styles.skeletonMedia}>
      <ShimmerBar
        style={{ height: 100, borderRadius: "var(--radius-default)" }}
      />
      <ShimmerBar
        style={{ height: 100, borderRadius: "var(--radius-default)" }}
      />
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className={styles.skeletonCard}>
      <ShimmerBar style={{ width: "60%", height: "1.25em" }} />
      <div className={styles.skeletonCardBody}>
        <ShimmerBar style={{ width: "90%" }} />
        <ShimmerBar style={{ width: "70%" }} />
      </div>
    </div>
  );
}

function SkeletonList() {
  return (
    <div className={styles.skeletonList}>
      {[0, 1, 2].map((i) => (
        <div key={i} className={styles.skeletonListItem}>
          <ShimmerBar
            style={{
              width: 8,
              height: 8,
              borderRadius: "var(--radius-full)",
              flexShrink: 0,
            }}
          />
          <ShimmerBar style={{ flex: 1, height: "1em" }} />
        </div>
      ))}
    </div>
  );
}

function SkeletonProgress() {
  return (
    <div className={styles.skeletonProgress}>
      <ShimmerBar style={{ width: "40%", height: "1em" }} />
      <ShimmerBar
        style={{ width: "100%", height: 8, borderRadius: "var(--radius-full)" }}
      />
    </div>
  );
}

function SkeletonGeneric() {
  return (
    <div className={styles.skeletonGeneric}>
      <ShimmerBar
        style={{ height: 40, borderRadius: "var(--radius-default)" }}
      />
    </div>
  );
}

function SkeletonSvg() {
  return (
    <div className={styles.skeletonSvg}>
      <ShimmerBar
        style={{ height: 160, borderRadius: "var(--radius-default)" }}
      />
    </div>
  );
}

const skeletonMap: Record<string, () => React.JSX.Element> = {
  text: SkeletonText,
  section: SkeletonSection,
  actions: SkeletonActions,
  table: SkeletonTable,
  code: SkeletonCode,
  "media-gallery": SkeletonMedia,
  card: SkeletonCard,
  list: SkeletonList,
  progress: SkeletonProgress,
  alert: SkeletonGeneric,
  "badge-group": SkeletonGeneric,
  accordion: SkeletonGeneric,
  separator: SkeletonGeneric,
  svg: SkeletonSvg,
};

export function SkeletonBlock({ type }: SkeletonBlockProps) {
  const Skeleton = skeletonMap[type] || SkeletonGeneric;
  return <Skeleton />;
}
