// Audio settings tab (F018)

import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAudioStore, getSoundsByCategory } from "../../../stores/audio";
import { SOUND_CATEGORIES, type SoundEvent } from "@commune/types";
import styles from "./AudioTab.module.css";

export function AudioTab() {
  const {
    preferences,
    setMasterEnabled,
    setMasterVolume,
    setRespectDnd,
    setSoundEnabled,
    setSoundVolume,
    previewSound,
    resetToDefaults,
  } = useAudioStore(
    useShallow((s) => ({
      preferences: s.preferences,
      setMasterEnabled: s.setMasterEnabled,
      setMasterVolume: s.setMasterVolume,
      setRespectDnd: s.setRespectDnd,
      setSoundEnabled: s.setSoundEnabled,
      setSoundVolume: s.setSoundVolume,
      previewSound: s.previewSound,
      resetToDefaults: s.resetToDefaults,
    })),
  );

  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({
    messages: false,
    voice: false,
    interactions: false,
    system: false,
  });

  const soundsByCategory = getSoundsByCategory();

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  const handlePreview = async (sound: SoundEvent) => {
    try {
      await previewSound(sound);
    } catch (error) {
      console.error("Failed to preview sound:", error);
    }
  };

  return (
    <div className={styles.container}>
      {/* Master Controls */}
      <div className={styles.masterSection}>
        <div className={styles.masterRow}>
          <label className={styles.toggleLabel}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={preferences.masterEnabled}
              onChange={(e) => setMasterEnabled(e.target.checked)}
            />
            <span className={styles.toggleText}>
              Enable Sound Notifications
            </span>
          </label>
        </div>

        <div className={styles.volumeRow}>
          <span className={styles.volumeLabel}>Master Volume</span>
          <div className={styles.volumeControl}>
            <input
              type="range"
              className={styles.volumeSlider}
              min="0"
              max="100"
              value={preferences.masterVolume}
              onChange={(e) => setMasterVolume(parseInt(e.target.value, 10))}
              disabled={!preferences.masterEnabled}
            />
            <span className={styles.volumeValue}>
              {preferences.masterVolume}%
            </span>
          </div>
        </div>

        <div className={styles.masterRow}>
          <label className={styles.toggleLabel}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={preferences.respectDnd}
              onChange={(e) => setRespectDnd(e.target.checked)}
              disabled={!preferences.masterEnabled}
            />
            <span className={styles.toggleText}>
              Mute sounds when Do Not Disturb
            </span>
          </label>
        </div>
      </div>

      {/* Sound Categories */}
      <div className={styles.categoriesSection}>
        <h3 className={styles.sectionTitle}>Individual Sounds</h3>

        {(
          Object.keys(soundsByCategory) as Array<keyof typeof soundsByCategory>
        ).map((category) => (
          <div key={category} className={styles.category}>
            <button
              className={styles.categoryHeader}
              onClick={() => toggleCategory(category)}
              aria-expanded={expandedCategories[category]}
            >
              <span className={styles.categoryName}>
                {SOUND_CATEGORIES[category]}
              </span>
              <svg
                className={`${styles.chevron} ${expandedCategories[category] ? styles.chevronExpanded : ""}`}
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {expandedCategories[category] && (
              <div className={styles.soundsList}>
                {soundsByCategory[category].map((sound) => {
                  const soundSettings = preferences.sounds[sound.id];
                  const isEnabled =
                    soundSettings?.enabled ?? sound.defaultEnabled;
                  const volume = soundSettings?.volume ?? sound.defaultVolume;

                  return (
                    <div key={sound.id} className={styles.soundItem}>
                      <div className={styles.soundHeader}>
                        <label className={styles.soundToggle}>
                          <input
                            type="checkbox"
                            className={styles.checkbox}
                            checked={isEnabled}
                            onChange={(e) =>
                              setSoundEnabled(sound.id, e.target.checked)
                            }
                            disabled={!preferences.masterEnabled}
                          />
                          <span className={styles.soundName}>{sound.name}</span>
                        </label>
                        <button
                          className={styles.previewButton}
                          onClick={() => handlePreview(sound.id)}
                          disabled={!preferences.masterEnabled || !isEnabled}
                          title="Preview sound"
                          aria-label={`Preview ${sound.name} sound`}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <polygon points="5 3 19 12 5 21 5 3" />
                          </svg>
                        </button>
                      </div>
                      <p className={styles.soundDescription}>
                        {sound.description}
                      </p>
                      {isEnabled && (
                        <div className={styles.soundVolume}>
                          <input
                            type="range"
                            className={styles.volumeSlider}
                            min="0"
                            max="100"
                            value={volume}
                            onChange={(e) =>
                              setSoundVolume(
                                sound.id,
                                parseInt(e.target.value, 10),
                              )
                            }
                            disabled={!preferences.masterEnabled}
                          />
                          <span className={styles.volumeValue}>{volume}%</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Reset Button */}
      <div className={styles.resetSection}>
        <button className={styles.resetButton} onClick={resetToDefaults}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
