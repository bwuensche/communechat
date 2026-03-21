import { useRef, useEffect, useId, useState } from "react";
import type { SvgBlock as SvgBlockType } from "@commune/types";
import { sanitizeSVG } from "../../../lib/sanitize";
import { useIntersectionObserver } from "../../../hooks/useIntersectionObserver";
import styles from "./ComponentBlocks.module.css";

interface SvgBlockProps {
  block: SvgBlockType;
  messageId: string;
  channelId: string;
}

/** Only allow safe CSS dimension values — digits with optional unit */
// eslint-disable-next-line security/detect-unsafe-regex
const SAFE_CSS_DIMENSION = /^\d+(\.\d+)?(%|px|em|rem|vw|vh)?$/;

function safeDimension(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  return SAFE_CSS_DIMENSION.test(value) ? value : fallback;
}

export function SvgBlock({ block }: SvgBlockProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useIntersectionObserver(containerRef, { threshold: 0.1 });
  const scopeId = useId().replace(/:/g, "");

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  useEffect(() => {
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) =>
      setPrefersReducedMotion(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  const shouldAnimate =
    isVisible &&
    block.animationBehavior !== "paused" &&
    !(block.animationBehavior === "reduced-motion" || prefersReducedMotion);

  useEffect(() => {
    if (!containerRef.current) return;

    const sanitized = sanitizeSVG(block.content);
    containerRef.current.innerHTML = sanitized;

    const svgEl = containerRef.current.querySelector("svg");
    if (svgEl) {
      // Scope SVG styles by adding a unique class to the root <svg>
      svgEl.classList.add(`svg-scope-${scopeId}`);

      // Apply viewBox override if provided
      if (block.viewBox) {
        svgEl.setAttribute("viewBox", block.viewBox);
      }
    }
  }, [block.content, block.viewBox, scopeId]);

  // Pause/resume animations based on visibility and preferences
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const svgEl = container.querySelector("svg");

    // SMIL animations — use pauseAnimations/unpauseAnimations for true pause/resume
    if (svgEl) {
      if (shouldAnimate) {
        svgEl.unpauseAnimations?.();
      } else {
        svgEl.pauseAnimations?.();
      }
    }

    // CSS animations
    const state = shouldAnimate ? "running" : "paused";
    container.querySelectorAll("*").forEach((el) => {
      (el as HTMLElement).style.animationPlayState = state;
    });
  }, [shouldAnimate]);

  return (
    <div
      ref={containerRef}
      className={styles.svgBlock}
      role="img"
      aria-label={block.alt || "SVG graphic"}
      style={{
        width: safeDimension(block.width, "100%"),
        maxHeight: safeDimension(block.maxHeight, "500px"),
      }}
    />
  );
}
