/**
 * Platform Health Indicator Component
 * Status badge showing overall platform health
 *
 * @example
 * <PlatformHealthIndicator
 *   status="healthy"
 *   uptime={99.9}
 *   responseTime={45}
 * />
 */

import { useState, memo } from "react";
import styles from "./Visualizations.module.css";

// ============================================================================
// Types
// ============================================================================

type HealthStatus = "healthy" | "degraded" | "critical";

interface ServiceHealth {
  name: string;
  status: "up" | "slow" | "down";
  latency: number;
}

interface PlatformHealthIndicatorProps {
  /** Overall health status */
  status: HealthStatus;
  /** Uptime percentage */
  uptime?: number;
  /** Average response time in ms */
  responseTime?: number;
  /** Error rate percentage */
  errorRate?: number;
  /** Last health check time */
  lastChecked?: string | Date;
  /** Individual service health */
  services?: ServiceHealth[];
  /** Additional class name */
  className?: string;
}

// ============================================================================
// Config
// ============================================================================

const STATUS_CONFIG = {
  healthy: {
    color: "var(--color-success-500)",
    bgColor: "rgba(var(--color-success-500-rgb), 0.15)",
    label: "All Systems Operational",
  },
  degraded: {
    color: "var(--color-warning-500)",
    bgColor: "rgba(var(--color-warning-500-rgb), 0.15)",
    label: "Degraded Performance",
  },
  critical: {
    color: "var(--color-error-500)",
    bgColor: "rgba(var(--color-error-500-rgb), 0.15)",
    label: "System Issues",
  },
};

const SERVICE_STATUS_CONFIG = {
  up: { color: "var(--color-success-500)", label: "Operational" },
  slow: { color: "var(--color-warning-500)", label: "Slow" },
  down: { color: "var(--color-error-500)", label: "Down" },
};

// ============================================================================
// Component
// ============================================================================

export const PlatformHealthIndicator = memo(function PlatformHealthIndicator({
  status,
  uptime = 100,
  responseTime = 0,
  errorRate = 0,
  lastChecked,
  services = [],
  className = "",
}: PlatformHealthIndicatorProps) {
  const [expanded, setExpanded] = useState(false);
  const config = STATUS_CONFIG[status];

  const formatTime = (date: string | Date) => {
    return new Date(date).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div
      className={`${styles.healthIndicator} ${styles[`health${status.charAt(0).toUpperCase()}${status.slice(1)}`]} ${className}`}
    >
      {/* Main status bar */}
      <button
        className={styles.healthHeader}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls="health-details"
      >
        {/* Animated status dot */}
        <div className={styles.healthDotContainer}>
          {/* Pulse ring (only for healthy) */}
          {status === "healthy" && (
            <div
              className={styles.healthPulseRing}
              style={{ borderColor: config.color }}
            />
          )}

          {/* Main dot */}
          <div
            className={styles.healthDot}
            style={{
              backgroundColor: config.color,
              boxShadow: `0 0 8px ${config.color}`,
            }}
          />
        </div>

        {/* Status text */}
        <div className={styles.healthText}>
          <div className={styles.healthLabel}>{config.label}</div>
          <div className={styles.healthMeta}>
            {uptime.toFixed(2)}% uptime • {responseTime}ms avg
          </div>
        </div>

        {/* Expand indicator */}
        <span
          className={`${styles.healthExpandIcon} ${expanded ? styles.healthExpandIconOpen : ""}`}
        >
          ▼
        </span>
      </button>

      {/* Expanded metrics */}
      {expanded && (
        <div id="health-details" className={styles.healthDetails}>
          {/* Quick metrics */}
          <div className={styles.healthMetrics}>
            <div className={styles.healthMetric}>
              <div className={styles.healthMetricLabel}>Response Time</div>
              <div className={styles.healthMetricValue}>{responseTime}ms</div>
            </div>
            <div className={styles.healthMetric}>
              <div className={styles.healthMetricLabel}>Error Rate</div>
              <div
                className={styles.healthMetricValue}
                style={{
                  color: errorRate > 1 ? "var(--color-error-500)" : undefined,
                }}
              >
                {errorRate.toFixed(2)}%
              </div>
            </div>
            {lastChecked && (
              <div className={styles.healthMetric}>
                <div className={styles.healthMetricLabel}>Last Check</div>
                <div className={styles.healthMetricValue}>
                  {formatTime(lastChecked)}
                </div>
              </div>
            )}
          </div>

          {/* Service list */}
          {services.length > 0 && (
            <div className={styles.healthServices}>
              <div className={styles.healthServicesLabel}>Services</div>
              {services.map((service, i) => {
                const serviceConfig = SERVICE_STATUS_CONFIG[service.status];
                return (
                  <div key={service.name} className={styles.healthServiceItem}>
                    <div className={styles.healthServiceInfo}>
                      <span
                        className={styles.healthServiceDot}
                        style={{ backgroundColor: serviceConfig.color }}
                      />
                      <span className={styles.healthServiceName}>
                        {service.name}
                      </span>
                    </div>
                    <span className={styles.healthServiceLatency}>
                      {service.latency}ms
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export default PlatformHealthIndicator;
