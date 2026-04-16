// Device settings tab (F019)

import { useState, useEffect, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "../../../stores/settings";
import {
  useMediaDevices,
  getDefaultDeviceOption,
  isDeviceAvailable,
} from "../../../hooks/useMediaDevices";
import { audioService } from "../../../services/audio";
import styles from "./DevicesTab.module.css";

export function DevicesTab() {
  const { settings, setAudioInput, setAudioOutput, setVideoInput } =
    useSettingsStore(
      useShallow((s) => ({
        settings: s.settings,
        setAudioInput: s.setAudioInput,
        setAudioOutput: s.setAudioOutput,
        setVideoInput: s.setVideoInput,
      })),
    );
  const { devices, isLoading, error, hasPermission, requestPermission } =
    useMediaDevices();

  // Audio meter state
  const [audioLevel, setAudioLevel] = useState(0);
  const [isTesting, setIsTesting] = useState(false);
  const [audioMeterError, setAudioMeterError] = useState<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);

  // Camera preview state
  const [showCameraPreview, setShowCameraPreview] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Clean up audio meter on unmount
  useEffect(() => {
    return () => {
      stopAudioMeter();
      stopCameraPreview();
    };
  }, []);

  // Validate selected devices still exist
  useEffect(() => {
    if (!isLoading && devices.audioInputs.length > 0) {
      if (
        !isDeviceAvailable(devices, settings.devices.audioInput, "audioinput")
      ) {
        setAudioInput(null);
      }
      if (
        !isDeviceAvailable(devices, settings.devices.audioOutput, "audiooutput")
      ) {
        setAudioOutput(null);
      }
      if (
        !isDeviceAvailable(devices, settings.devices.videoInput, "videoinput")
      ) {
        setVideoInput(null);
      }
    }
  }, [
    devices,
    isLoading,
    settings.devices,
    setAudioInput,
    setAudioOutput,
    setVideoInput,
  ]);

  /**
   * Start the audio level meter
   */
  const startAudioMeter = useCallback(async () => {
    try {
      setAudioMeterError(null);
      const constraints: MediaStreamConstraints = {
        audio: settings.devices.audioInput
          ? { deviceId: { exact: settings.devices.audioInput } }
          : true,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyserRef.current = analyser;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateLevel = () => {
        if (!analyserRef.current) return;

        analyserRef.current.getByteFrequencyData(dataArray);
        const average = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        const normalized = Math.min(100, (average / 128) * 100);
        setAudioLevel(normalized);

        animationRef.current = requestAnimationFrame(updateLevel);
      };

      updateLevel();
      setIsTesting(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to access microphone";
      console.error("Failed to start audio meter:", err);
      setAudioMeterError(message);
    }
  }, [settings.devices.audioInput]);

  /**
   * Stop the audio level meter
   */
  const stopAudioMeter = useCallback(() => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    analyserRef.current = null;
    setAudioLevel(0);
    setIsTesting(false);
  }, []);

  /**
   * Toggle audio meter test
   */
  const toggleAudioTest = useCallback(() => {
    if (isTesting) {
      stopAudioMeter();
    } else {
      startAudioMeter();
    }
  }, [isTesting, startAudioMeter, stopAudioMeter]);

  /**
   * Play test sound through selected output
   */
  const playTestSound = useCallback(async () => {
    try {
      // Play a test sound through the audio service
      await audioService.playPreview("voice:connected", 0.7);
    } catch (err) {
      console.error("Failed to play test sound:", err);
    }
  }, []);

  /**
   * Start camera preview
   */
  const startCameraPreview = useCallback(async () => {
    try {
      setCameraError(null);
      const constraints: MediaStreamConstraints = {
        video: settings.devices.videoInput
          ? { deviceId: { exact: settings.devices.videoInput } }
          : true,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      cameraStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      setShowCameraPreview(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to access camera";
      console.error("Failed to start camera preview:", err);
      setCameraError(message);
    }
  }, [settings.devices.videoInput]);

  /**
   * Stop camera preview
   */
  const stopCameraPreview = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setShowCameraPreview(false);
  }, []);

  /**
   * Toggle camera preview
   */
  const toggleCameraPreview = useCallback(() => {
    if (showCameraPreview) {
      stopCameraPreview();
    } else {
      startCameraPreview();
    }
  }, [showCameraPreview, startCameraPreview, stopCameraPreview]);

  // Track previous device values to detect changes
  const prevAudioInputRef = useRef(settings.devices.audioInput);
  const prevVideoInputRef = useRef(settings.devices.videoInput);

  // Restart audio meter when input device changes
  useEffect(() => {
    // Only restart if device actually changed and we're testing
    if (
      prevAudioInputRef.current !== settings.devices.audioInput &&
      isTesting
    ) {
      stopAudioMeter();
      startAudioMeter();
    }
    prevAudioInputRef.current = settings.devices.audioInput;
  }, [settings.devices.audioInput, isTesting, stopAudioMeter, startAudioMeter]);

  // Restart camera preview when video device changes
  useEffect(() => {
    // Only restart if device actually changed and preview is showing
    if (
      prevVideoInputRef.current !== settings.devices.videoInput &&
      showCameraPreview
    ) {
      stopCameraPreview();
      startCameraPreview();
    }
    prevVideoInputRef.current = settings.devices.videoInput;
  }, [
    settings.devices.videoInput,
    showCameraPreview,
    stopCameraPreview,
    startCameraPreview,
  ]);

  const handleRequestPermission = async () => {
    await requestPermission("both");
  };

  if (error && !hasPermission) {
    return (
      <div className={styles.container}>
        <div className={styles.permissionSection}>
          <div className={styles.permissionIcon}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </div>
          <h3 className={styles.permissionTitle}>Device Access Required</h3>
          <p className={styles.permissionText}>
            To select your microphone, speaker, and camera, we need permission
            to access your devices.
          </p>
          <button
            className={styles.permissionButton}
            onClick={handleRequestPermission}
          >
            Grant Permission
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {/* Audio Input Section */}
      <div className={styles.section}>
        <label className={styles.label}>
          <span className={styles.labelText}>Input Device</span>
          <div className={styles.selectWrapper}>
            <select
              className={styles.select}
              value={settings.devices.audioInput || ""}
              onChange={(e) => setAudioInput(e.target.value || null)}
              disabled={isLoading}
            >
              <option value="">
                {getDefaultDeviceOption("audioinput").label}
              </option>
              {devices.audioInputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
            <svg
              className={styles.selectIcon}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </label>

        <div className={styles.meterSection}>
          <span className={styles.meterLabel}>Input Level</span>
          <div className={styles.meter}>
            <div
              className={styles.meterFill}
              style={{ width: `${audioLevel}%` }}
            />
          </div>
        </div>

        <button
          className={`${styles.testButton} ${isTesting ? styles.testButtonActive : ""}`}
          onClick={toggleAudioTest}
        >
          {isTesting ? "Stop Test" : "Test Microphone"}
        </button>

        {audioMeterError && (
          <div className={styles.errorMessage} role="alert">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
            {audioMeterError}
          </div>
        )}
      </div>

      {/* Audio Output Section */}
      <div className={styles.section}>
        <label className={styles.label}>
          <span className={styles.labelText}>Output Device</span>
          <div className={styles.selectWrapper}>
            <select
              className={styles.select}
              value={settings.devices.audioOutput || ""}
              onChange={(e) => setAudioOutput(e.target.value || null)}
              disabled={isLoading}
            >
              <option value="">
                {getDefaultDeviceOption("audiooutput").label}
              </option>
              {devices.audioOutputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
            <svg
              className={styles.selectIcon}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </label>

        <button className={styles.testButton} onClick={playTestSound}>
          Test Speaker
        </button>
      </div>

      <div className={styles.divider} />

      {/* Video Input Section */}
      <div className={styles.section}>
        <label className={styles.label}>
          <span className={styles.labelText}>Camera</span>
          <span className={styles.labelHint}>(for future video calls)</span>
          <div className={styles.selectWrapper}>
            <select
              className={styles.select}
              value={settings.devices.videoInput || ""}
              onChange={(e) => setVideoInput(e.target.value || null)}
              disabled={isLoading}
            >
              <option value="">
                {getDefaultDeviceOption("videoinput").label}
              </option>
              {devices.videoInputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
            <svg
              className={styles.selectIcon}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </label>

        <button
          className={`${styles.testButton} ${showCameraPreview ? styles.testButtonActive : ""}`}
          onClick={toggleCameraPreview}
        >
          {showCameraPreview ? "Stop Preview" : "Enable Preview"}
        </button>

        {showCameraPreview && (
          <div className={styles.cameraPreview}>
            <video
              ref={videoRef}
              className={styles.cameraVideo}
              autoPlay
              playsInline
              muted
            />
          </div>
        )}

        {cameraError && (
          <div className={styles.errorMessage} role="alert">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
            {cameraError}
          </div>
        )}

        <p className={styles.infoText}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          Camera will be used when video calls are available
        </p>
      </div>
    </div>
  );
}
