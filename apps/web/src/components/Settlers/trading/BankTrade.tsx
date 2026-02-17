// BankTrade Component - Trading with the bank/ports

import React, { useState, useMemo } from "react";
import type {
  SettlersResourceHand,
  SettlersResourceType,
} from "@commune/types";
import { RESOURCE_CONFIG } from "@commune/types";

const RESOURCE_ORDER: SettlersResourceType[] = [
  "water",
  "energy",
  "minerals",
  "oxygen",
  "carbon",
];

interface BankTradeProps {
  playerResources: SettlersResourceHand;
  tradeRatios: Record<SettlersResourceType, number>;
  onTrade: (
    give: SettlersResourceType,
    receive: SettlersResourceType,
    amount: number,
  ) => void;
  onClose: () => void;
}

export const BankTrade: React.FC<BankTradeProps> = ({
  playerResources,
  tradeRatios,
  onTrade,
  onClose,
}) => {
  const [giveResource, setGiveResource] = useState<SettlersResourceType | null>(
    null,
  );
  const [receiveResource, setReceiveResource] =
    useState<SettlersResourceType | null>(null);
  const [tradeAmount, setTradeAmount] = useState(1);

  // Calculate max trades possible
  const maxTrades = useMemo(() => {
    if (!giveResource) return 0;
    const ratio = tradeRatios[giveResource];
    return Math.floor(playerResources[giveResource] / ratio);
  }, [giveResource, playerResources, tradeRatios]);

  // Calculate resources needed
  const resourcesNeeded = useMemo(() => {
    if (!giveResource) return 0;
    return tradeRatios[giveResource] * tradeAmount;
  }, [giveResource, tradeRatios, tradeAmount]);

  const canTrade =
    giveResource &&
    receiveResource &&
    giveResource !== receiveResource &&
    tradeAmount > 0 &&
    tradeAmount <= maxTrades;

  const handleTrade = () => {
    if (canTrade && giveResource && receiveResource) {
      onTrade(giveResource, receiveResource, tradeAmount);
      setTradeAmount(1);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-4)",
        padding: "var(--space-4)",
        background: "var(--color-bg-elevated)",
        borderRadius: "var(--radius-lg)",
        maxWidth: "400px",
        width: "100%",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <h3
          style={{
            fontSize: "var(--text-lg)",
            fontWeight: "var(--font-semibold)",
            fontFamily: "var(--font-display)",
            color: "var(--color-text-primary)",
          }}
        >
          🏦 Bank Trade
        </h3>
        <button
          onClick={onClose}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 28,
            height: 28,
            padding: 0,
            background: "transparent",
            color: "var(--color-text-muted)",
            border: "none",
            cursor: "pointer",
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            style={{ width: 16, height: 16 }}
          >
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </div>

      {/* Trade ratios info */}
      <div
        style={{
          padding: "var(--space-2)",
          background: "var(--color-bg-surface)",
          borderRadius: "var(--radius-default)",
          fontSize: "var(--text-xs)",
          color: "var(--color-text-muted)",
        }}
      >
        <p style={{ marginBottom: "var(--space-1)" }}>Your trade ratios:</p>
        <div
          style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}
        >
          {RESOURCE_ORDER.map((resource) => {
            const config = RESOURCE_CONFIG[resource];
            const ratio = tradeRatios[resource];
            return (
              <span key={resource} style={{ fontFamily: "var(--font-mono)" }}>
                {config.emoji} {ratio}:1
              </span>
            );
          })}
        </div>
      </div>

      {/* Give section */}
      <div>
        <label
          style={{
            display: "block",
            fontSize: "var(--text-sm)",
            fontWeight: "var(--font-medium)",
            color: "var(--color-error-500)",
            marginBottom: "var(--space-2)",
          }}
        >
          Give to bank
        </label>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "var(--space-2)",
          }}
        >
          {RESOURCE_ORDER.map((resource) => {
            const config = RESOURCE_CONFIG[resource];
            const count = playerResources[resource];
            const ratio = tradeRatios[resource];
            const canSelect = count >= ratio;
            const isSelected = giveResource === resource;

            return (
              <button
                key={resource}
                onClick={() => {
                  setGiveResource(isSelected ? null : resource);
                  setTradeAmount(1);
                }}
                disabled={!canSelect && !isSelected}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "var(--space-1)",
                  padding: "var(--space-2)",
                  background: isSelected
                    ? "var(--color-error-500)"
                    : "var(--color-bg-surface)",
                  color: isSelected
                    ? "var(--color-neutral-100)"
                    : "var(--color-text-primary)",
                  border: "2px solid",
                  borderColor: isSelected
                    ? "var(--color-error-500)"
                    : "var(--color-border-subtle)",
                  borderRadius: "var(--radius-default)",
                  cursor: canSelect || isSelected ? "pointer" : "not-allowed",
                  opacity: canSelect || isSelected ? 1 : 0.4,
                  minWidth: "60px",
                }}
              >
                <span style={{ fontSize: "var(--text-lg)" }}>
                  {config.emoji}
                </span>
                <span
                  style={{
                    fontSize: "var(--text-xs)",
                    fontFamily: "var(--font-mono)",
                  }}
                >
                  {count}
                </span>
                <span
                  style={{
                    fontSize: "var(--text-xs)",
                    color: isSelected ? "inherit" : "var(--color-text-muted)",
                  }}
                >
                  {ratio}:1
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Receive section */}
      <div>
        <label
          style={{
            display: "block",
            fontSize: "var(--text-sm)",
            fontWeight: "var(--font-medium)",
            color: "var(--color-success-500)",
            marginBottom: "var(--space-2)",
          }}
        >
          Receive from bank
        </label>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "var(--space-2)",
          }}
        >
          {RESOURCE_ORDER.map((resource) => {
            const config = RESOURCE_CONFIG[resource];
            const isSelected = receiveResource === resource;
            const isGiveResource = giveResource === resource;

            return (
              <button
                key={resource}
                onClick={() => setReceiveResource(isSelected ? null : resource)}
                disabled={isGiveResource}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "var(--space-1)",
                  padding: "var(--space-2)",
                  background: isSelected
                    ? "var(--color-success-500)"
                    : "var(--color-bg-surface)",
                  color: isSelected
                    ? "var(--color-neutral-100)"
                    : "var(--color-text-primary)",
                  border: "2px solid",
                  borderColor: isSelected
                    ? "var(--color-success-500)"
                    : "var(--color-border-subtle)",
                  borderRadius: "var(--radius-default)",
                  cursor: isGiveResource ? "not-allowed" : "pointer",
                  opacity: isGiveResource ? 0.4 : 1,
                  minWidth: "60px",
                }}
              >
                <span style={{ fontSize: "var(--text-lg)" }}>
                  {config.emoji}
                </span>
                <span style={{ fontSize: "var(--text-sm)" }}>
                  {config.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Amount selector */}
      {giveResource && (
        <div>
          <label
            style={{
              display: "block",
              fontSize: "var(--text-sm)",
              fontWeight: "var(--font-medium)",
              color: "var(--color-text-secondary)",
              marginBottom: "var(--space-2)",
            }}
          >
            Trade amount
          </label>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
            }}
          >
            <button
              onClick={() => setTradeAmount(Math.max(1, tradeAmount - 1))}
              disabled={tradeAmount <= 1}
              style={{
                width: "32px",
                height: "32px",
                background: "var(--color-bg-surface)",
                color: "var(--color-text-primary)",
                border: "1px solid var(--color-border-subtle)",
                borderRadius: "var(--radius-default)",
                cursor: tradeAmount <= 1 ? "not-allowed" : "pointer",
                opacity: tradeAmount <= 1 ? 0.5 : 1,
              }}
            >
              −
            </button>
            <span
              style={{
                fontSize: "var(--text-lg)",
                fontWeight: "var(--font-bold)",
                fontFamily: "var(--font-mono)",
                minWidth: "40px",
                textAlign: "center",
              }}
            >
              {tradeAmount}
            </span>
            <button
              onClick={() =>
                setTradeAmount(Math.min(maxTrades, tradeAmount + 1))
              }
              disabled={tradeAmount >= maxTrades}
              style={{
                width: "32px",
                height: "32px",
                background: "var(--color-bg-surface)",
                color: "var(--color-text-primary)",
                border: "1px solid var(--color-border-subtle)",
                borderRadius: "var(--radius-default)",
                cursor: tradeAmount >= maxTrades ? "not-allowed" : "pointer",
                opacity: tradeAmount >= maxTrades ? 0.5 : 1,
              }}
            >
              +
            </button>
            <span
              style={{
                fontSize: "var(--text-xs)",
                color: "var(--color-text-muted)",
              }}
            >
              (max {maxTrades})
            </span>
          </div>
        </div>
      )}

      {/* Trade preview */}
      {giveResource && receiveResource && (
        <div
          style={{
            padding: "var(--space-3)",
            background: "var(--color-bg-surface)",
            borderRadius: "var(--radius-default)",
            textAlign: "center",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "var(--space-3)",
            }}
          >
            <span
              style={{
                fontSize: "var(--text-lg)",
                color: "var(--color-error-500)",
              }}
            >
              {RESOURCE_CONFIG[giveResource].emoji} -{resourcesNeeded}
            </span>
            <span
              style={{
                fontSize: "var(--text-lg)",
                color: "var(--color-text-muted)",
              }}
            >
              →
            </span>
            <span
              style={{
                fontSize: "var(--text-lg)",
                color: "var(--color-success-500)",
              }}
            >
              {RESOURCE_CONFIG[receiveResource].emoji} +{tradeAmount}
            </span>
          </div>
        </div>
      )}

      {/* Actions */}
      <div
        style={{
          display: "flex",
          gap: "var(--space-2)",
          justifyContent: "flex-end",
        }}
      >
        <button
          onClick={onClose}
          style={{
            padding: "var(--space-2) var(--space-4)",
            background: "var(--color-bg-surface)",
            color: "var(--color-text-secondary)",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: "var(--radius-default)",
            fontFamily: "var(--font-body)",
            fontWeight: "var(--font-medium)",
            fontSize: "var(--text-sm)",
            cursor: "pointer",
          }}
        >
          Cancel
        </button>
        <button
          onClick={handleTrade}
          disabled={!canTrade}
          style={{
            padding: "var(--space-2) var(--space-4)",
            background: canTrade
              ? "var(--color-primary-500)"
              : "var(--color-bg-tertiary)",
            color: canTrade
              ? "var(--color-neutral-100)"
              : "var(--color-text-muted)",
            border: "none",
            borderRadius: "var(--radius-default)",
            fontFamily: "var(--font-body)",
            fontWeight: "var(--font-semibold)",
            fontSize: "var(--text-sm)",
            cursor: canTrade ? "pointer" : "not-allowed",
          }}
        >
          Trade
        </button>
      </div>
    </div>
  );
};

export default BankTrade;
