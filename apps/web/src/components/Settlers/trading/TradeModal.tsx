// TradeModal Component - Player-to-player and bank trading UI

import React, { useState } from "react";
import type {
  SettlersResourceHand,
  SettlersResourceType,
  SettlersPlayerState,
} from "@commune/types";
import { SETTLERS_CONSTANTS } from "@commune/types";
import { ResourceSelector, ResourceSummary } from "./ResourceSelector";
import { BankTrade } from "./BankTrade";

// Default bank trade ratios (4:1 without trading post bonuses)
const DEFAULT_TRADE_RATIOS: Record<SettlersResourceType, number> = {
  water: SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO,
  energy: SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO,
  minerals: SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO,
  oxygen: SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO,
  carbon: SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO,
};

type TradeTab = "player" | "bank";

interface TradeModalProps {
  localPlayer: SettlersPlayerState;
  otherPlayers: SettlersPlayerState[];
  onProposeTrade: (
    targetPlayerId: string | null,
    offer: Partial<SettlersResourceHand>,
    request: Partial<SettlersResourceHand>,
  ) => void;
  onBankTrade: (
    give: SettlersResourceType,
    receive: SettlersResourceType,
    amount: number,
  ) => void;
  onClose: () => void;
}

export const TradeModal: React.FC<TradeModalProps> = ({
  localPlayer,
  otherPlayers,
  onProposeTrade,
  onBankTrade,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<TradeTab>("player");
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [offering, setOffering] = useState<Partial<SettlersResourceHand>>({});
  const [requesting, setRequesting] = useState<Partial<SettlersResourceHand>>(
    {},
  );

  const hasOffer = Object.keys(offering).length > 0;
  const hasRequest = Object.keys(requesting).length > 0;
  const canPropose = hasOffer && hasRequest;

  const handlePropose = () => {
    if (canPropose) {
      onProposeTrade(selectedPlayer, offering, requesting);
      setOffering({});
      setRequesting({});
    }
  };

  const handleBroadcast = () => {
    if (canPropose) {
      onProposeTrade(null, offering, requesting);
      setOffering({});
      setRequesting({});
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1100,
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          background: "var(--color-bg-base)",
          borderRadius: "var(--radius-lg)",
          maxWidth: "600px",
          width: "95%",
          maxHeight: "90vh",
          overflow: "auto",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with tabs */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            borderBottom: "1px solid var(--color-border-subtle)",
          }}
        >
          <button
            onClick={() => setActiveTab("player")}
            style={{
              flex: 1,
              padding: "var(--space-3) var(--space-4)",
              background:
                activeTab === "player"
                  ? "var(--color-bg-elevated)"
                  : "transparent",
              color:
                activeTab === "player"
                  ? "var(--color-text-primary)"
                  : "var(--color-text-muted)",
              border: "none",
              borderBottom:
                activeTab === "player"
                  ? "2px solid var(--color-primary-500)"
                  : "2px solid transparent",
              fontFamily: "var(--font-display)",
              fontWeight: "var(--font-semibold)",
              fontSize: "var(--text-sm)",
              cursor: "pointer",
            }}
          >
            🤝 Player Trade
          </button>
          <button
            onClick={() => setActiveTab("bank")}
            style={{
              flex: 1,
              padding: "var(--space-3) var(--space-4)",
              background:
                activeTab === "bank"
                  ? "var(--color-bg-elevated)"
                  : "transparent",
              color:
                activeTab === "bank"
                  ? "var(--color-text-primary)"
                  : "var(--color-text-muted)",
              border: "none",
              borderBottom:
                activeTab === "bank"
                  ? "2px solid var(--color-primary-500)"
                  : "2px solid transparent",
              fontFamily: "var(--font-display)",
              fontWeight: "var(--font-semibold)",
              fontSize: "var(--text-sm)",
              cursor: "pointer",
            }}
          >
            🏦 Bank Trade
          </button>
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

        {/* Content */}
        <div style={{ padding: "var(--space-4)" }}>
          {activeTab === "player" ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--space-4)",
              }}
            >
              {/* Player selector */}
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
                  Trade with (optional - leave empty to broadcast)
                </label>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "var(--space-2)",
                  }}
                >
                  {otherPlayers.map((player) => (
                    <button
                      key={player.id}
                      onClick={() =>
                        setSelectedPlayer(
                          selectedPlayer === player.id ? null : player.id,
                        )
                      }
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "var(--space-2)",
                        padding: "var(--space-2) var(--space-3)",
                        background:
                          selectedPlayer === player.id
                            ? player.color
                            : "var(--color-bg-surface)",
                        color:
                          selectedPlayer === player.id
                            ? "var(--color-neutral-100)"
                            : "var(--color-text-primary)",
                        border: "2px solid",
                        borderColor:
                          selectedPlayer === player.id
                            ? player.color
                            : "var(--color-border-subtle)",
                        borderRadius: "var(--radius-default)",
                        cursor: "pointer",
                        fontFamily: "var(--font-body)",
                        fontSize: "var(--text-sm)",
                      }}
                    >
                      <div
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          background:
                            selectedPlayer === player.id
                              ? "var(--color-neutral-100)"
                              : player.color,
                        }}
                      />
                      {player.username}
                    </button>
                  ))}
                </div>
              </div>

              {/* Trade offer */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "var(--space-3)",
                }}
              >
                <ResourceSelector
                  selected={offering}
                  maxAmounts={localPlayer.resources}
                  onChange={setOffering}
                  label="You give"
                  mode="give"
                />
                <ResourceSelector
                  selected={requesting}
                  onChange={setRequesting}
                  label="You receive"
                  mode="receive"
                />
              </div>

              {/* Trade summary */}
              {(hasOffer || hasRequest) && (
                <div
                  style={{
                    padding: "var(--space-3)",
                    background: "var(--color-bg-elevated)",
                    borderRadius: "var(--radius-default)",
                    border: "1px solid var(--color-border-subtle)",
                  }}
                >
                  <p
                    style={{
                      fontSize: "var(--text-sm)",
                      color: "var(--color-text-secondary)",
                      marginBottom: "var(--space-2)",
                    }}
                  >
                    Trade Summary
                  </p>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "var(--space-3)",
                    }}
                  >
                    <div>
                      <p
                        style={{
                          fontSize: "var(--text-xs)",
                          color: "var(--color-text-muted)",
                          marginBottom: "var(--space-1)",
                        }}
                      >
                        Offering:
                      </p>
                      <ResourceSummary resources={offering} mode="give" />
                    </div>
                    <span
                      style={{
                        fontSize: "var(--text-xl)",
                        color: "var(--color-text-muted)",
                      }}
                    >
                      ⇄
                    </span>
                    <div>
                      <p
                        style={{
                          fontSize: "var(--text-xs)",
                          color: "var(--color-text-muted)",
                          marginBottom: "var(--space-1)",
                        }}
                      >
                        Requesting:
                      </p>
                      <ResourceSummary resources={requesting} mode="receive" />
                    </div>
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

                {selectedPlayer ? (
                  <button
                    onClick={handlePropose}
                    disabled={!canPropose}
                    style={{
                      padding: "var(--space-2) var(--space-4)",
                      background: canPropose
                        ? "var(--color-primary-500)"
                        : "var(--color-bg-tertiary)",
                      color: canPropose
                        ? "var(--color-neutral-100)"
                        : "var(--color-text-muted)",
                      border: "none",
                      borderRadius: "var(--radius-default)",
                      fontFamily: "var(--font-body)",
                      fontWeight: "var(--font-semibold)",
                      fontSize: "var(--text-sm)",
                      cursor: canPropose ? "pointer" : "not-allowed",
                    }}
                  >
                    Propose Trade
                  </button>
                ) : (
                  <button
                    onClick={handleBroadcast}
                    disabled={!canPropose}
                    style={{
                      padding: "var(--space-2) var(--space-4)",
                      background: canPropose
                        ? "var(--color-warning-500)"
                        : "var(--color-bg-tertiary)",
                      color: canPropose
                        ? "var(--color-neutral-900)"
                        : "var(--color-text-muted)",
                      border: "none",
                      borderRadius: "var(--radius-default)",
                      fontFamily: "var(--font-body)",
                      fontWeight: "var(--font-semibold)",
                      fontSize: "var(--text-sm)",
                      cursor: canPropose ? "pointer" : "not-allowed",
                    }}
                  >
                    📢 Broadcast to All
                  </button>
                )}
              </div>
            </div>
          ) : (
            <BankTrade
              playerResources={localPlayer.resources}
              tradeRatios={DEFAULT_TRADE_RATIOS}
              onTrade={onBankTrade}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default TradeModal;
