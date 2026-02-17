// User settings modal (F018, F019)

import { useState, useEffect, useRef, useCallback } from "react";
import { AccountTab } from "./AccountTab";
import { DevicesTab } from "./DevicesTab";
import { VoiceVideoTab } from "./VoiceVideoTab";
import { AudioTab } from "./AudioTab";
import { AppearanceTab } from "./AppearanceTab";
import { NotificationsTab } from "./NotificationsTab";
import { PrivacyTab } from "./PrivacyTab";
import styles from "./UserSettings.module.css";

type TabId =
  | "account"
  | "devices"
  | "voice"
  | "audio"
  | "appearance"
  | "notifications"
  | "privacy";

const TABS: { id: TabId; label: string }[] = [
  { id: "account", label: "Account" },
  { id: "devices", label: "Devices" },
  { id: "voice", label: "Voice & Video" },
  { id: "audio", label: "Audio" },
  { id: "appearance", label: "Appearance" },
  { id: "notifications", label: "Notifications" },
  { id: "privacy", label: "Privacy" },
];

interface UserSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

export function UserSettings({ isOpen, onClose }: UserSettingsProps) {
  const [activeTab, setActiveTab] = useState<TabId>("account");
  const modalRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollIndicators = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);

  // Check scroll indicators on mount and resize
  useEffect(() => {
    if (!isOpen) return;
    // Small delay to let the modal render
    const timer = setTimeout(updateScrollIndicators, 50);
    window.addEventListener("resize", updateScrollIndicators);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", updateScrollIndicators);
    };
  }, [isOpen, updateScrollIndicators]);

  // Scroll active tab into view
  useEffect(() => {
    if (!tabsRef.current) return;
    const activeButton = tabsRef.current.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    );
    if (activeButton) {
      activeButton.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
      // Update indicators after scroll settles
      setTimeout(updateScrollIndicators, 300);
    }
  }, [activeTab, updateScrollIndicators]);

  // Focus trap: get all focusable elements
  const getFocusableElements = useCallback(() => {
    if (!modalRef.current) return [];
    return Array.from(
      modalRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hasAttribute("disabled"));
  }, []);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }

      // Focus trap with Tab key
      if (e.key === "Tab") {
        const focusableElements = getFocusableElements();
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (!firstElement || !lastElement) return;

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    if (isOpen) {
      // Store the previously focused element
      previousActiveElement.current = document.activeElement as HTMLElement;
      document.addEventListener("keydown", handleKeyDown);

      // Focus the first focusable element in the modal
      requestAnimationFrame(() => {
        const focusableElements = getFocusableElements();
        const firstFocusable = focusableElements[0];
        if (firstFocusable) {
          firstFocusable.focus();
        }
      });
    }

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      // Restore focus to previously focused element
      if (previousActiveElement.current && !isOpen) {
        previousActiveElement.current.focus();
      }
    };
  }, [isOpen, onClose, getFocusableElements]);

  // Handle tab navigation with arrow keys
  const handleTabKeyDown = useCallback(
    (e: React.KeyboardEvent, currentIndex: number) => {
      let newIndex = currentIndex;

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        newIndex = (currentIndex + 1) % TABS.length;
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        newIndex = (currentIndex - 1 + TABS.length) % TABS.length;
      } else if (e.key === "Home") {
        e.preventDefault();
        newIndex = 0;
      } else if (e.key === "End") {
        e.preventDefault();
        newIndex = TABS.length - 1;
      } else {
        return;
      }

      const newTab = TABS[newIndex];
      if (newTab) setActiveTab(newTab.id);
      // Focus the new tab
      const tabButtons =
        document.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      tabButtons[newIndex]?.focus();
    },
    [],
  );

  if (!isOpen) return null;

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div className={styles.overlay} onClick={handleOverlayClick}>
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-settings-title"
      >
        <div className={styles.header}>
          <h2 id="user-settings-title" className={styles.title}>
            User Settings
          </h2>
          <button
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close settings"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div
          className={`${styles.tabsWrapper} ${canScrollLeft ? styles.canScrollLeft : ""} ${canScrollRight ? styles.canScrollRight : ""}`}
        >
          <div
            ref={tabsRef}
            className={styles.tabs}
            role="tablist"
            aria-label="Settings sections"
            onScroll={updateScrollIndicators}
          >
            {TABS.map((tab, index) => (
              <button
                key={tab.id}
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls={`tabpanel-${tab.id}`}
                tabIndex={activeTab === tab.id ? 0 : -1}
                className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ""}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div
          className={styles.tabContent}
          role="tabpanel"
          id={`tabpanel-${activeTab}`}
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === "account" && <AccountTab />}
          {activeTab === "devices" && <DevicesTab />}
          {activeTab === "voice" && <VoiceVideoTab />}
          {activeTab === "audio" && <AudioTab />}
          {activeTab === "appearance" && <AppearanceTab />}
          {activeTab === "notifications" && <NotificationsTab />}
          {activeTab === "privacy" && <PrivacyTab />}
        </div>
      </div>
    </div>
  );
}
