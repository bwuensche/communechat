// Media device enumeration hook (F019)

import { useState, useEffect, useCallback, useRef } from "react";
import type { MediaDeviceOption } from "@commune/types";

interface MediaDevices {
  audioInputs: MediaDeviceOption[];
  audioOutputs: MediaDeviceOption[];
  videoInputs: MediaDeviceOption[];
}

interface UseMediaDevicesResult {
  devices: MediaDevices;
  isLoading: boolean;
  error: string | null;
  hasPermission: boolean;
  requestPermission: (type: "audio" | "video" | "both") => Promise<boolean>;
  refresh: () => Promise<void>;
}

const EMPTY_DEVICES: MediaDevices = {
  audioInputs: [],
  audioOutputs: [],
  videoInputs: [],
};

/**
 * Check if MediaDevices API is available
 */
function isMediaDevicesSupported(): boolean {
  return !!(navigator.mediaDevices && navigator.mediaDevices.enumerateDevices);
}

/**
 * Convert MediaDeviceInfo to our simplified type
 */
function toMediaDeviceOption(device: MediaDeviceInfo): MediaDeviceOption {
  return {
    deviceId: device.deviceId,
    label: device.label || getDefaultLabel(device.kind, device.deviceId),
    kind: device.kind as MediaDeviceOption["kind"],
  };
}

/**
 * Generate a default label for devices without permission
 */
function getDefaultLabel(kind: string, deviceId: string): string {
  const shortId = deviceId.slice(0, 8);
  switch (kind) {
    case "audioinput":
      return `Microphone (${shortId})`;
    case "audiooutput":
      return `Speaker (${shortId})`;
    case "videoinput":
      return `Camera (${shortId})`;
    default:
      return `Device (${shortId})`;
  }
}

/**
 * Hook for enumerating and managing media devices
 */
export function useMediaDevices(): UseMediaDevicesResult {
  const [devices, setDevices] = useState<MediaDevices>(EMPTY_DEVICES);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasPermission, setHasPermission] = useState(false);
  const mountedRef = useRef(true);

  /**
   * Enumerate available media devices
   */
  const enumerateDevices = useCallback(async () => {
    if (!isMediaDevicesSupported()) {
      setError("Media devices not supported in this browser");
      setIsLoading(false);
      return;
    }

    try {
      const deviceList = await navigator.mediaDevices.enumerateDevices();

      if (!mountedRef.current) return;

      const audioInputs: MediaDeviceOption[] = [];
      const audioOutputs: MediaDeviceOption[] = [];
      const videoInputs: MediaDeviceOption[] = [];

      // Check if we have permission (devices have labels)
      let hasLabels = false;

      for (const device of deviceList) {
        if (device.label) hasLabels = true;

        const option = toMediaDeviceOption(device);

        switch (device.kind) {
          case "audioinput":
            audioInputs.push(option);
            break;
          case "audiooutput":
            audioOutputs.push(option);
            break;
          case "videoinput":
            videoInputs.push(option);
            break;
        }
      }

      setDevices({ audioInputs, audioOutputs, videoInputs });
      setHasPermission(hasLabels);
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;

      const message =
        err instanceof Error ? err.message : "Failed to enumerate devices";
      setError(message);
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  /**
   * Request permission to access media devices
   */
  const requestPermission = useCallback(
    async (type: "audio" | "video" | "both"): Promise<boolean> => {
      if (!isMediaDevicesSupported()) {
        setError("Media devices not supported in this browser");
        return false;
      }

      try {
        const constraints: MediaStreamConstraints = {
          audio: type === "audio" || type === "both",
          video: type === "video" || type === "both",
        };

        // Request permission by getting user media
        const stream = await navigator.mediaDevices.getUserMedia(constraints);

        // Immediately stop all tracks - we just needed permission
        stream.getTracks().forEach((track) => track.stop());

        // Re-enumerate devices now that we have permission
        await enumerateDevices();

        return true;
      } catch (err) {
        if (!mountedRef.current) return false;

        const message =
          err instanceof Error ? err.message : "Permission denied";
        setError(message);
        return false;
      }
    },
    [enumerateDevices],
  );

  /**
   * Refresh device list
   */
  const refresh = useCallback(async () => {
    setIsLoading(true);
    await enumerateDevices();
  }, [enumerateDevices]);

  // Initial enumeration
  useEffect(() => {
    mountedRef.current = true;
    enumerateDevices();

    return () => {
      mountedRef.current = false;
    };
  }, [enumerateDevices]);

  // Listen for device changes
  useEffect(() => {
    if (!isMediaDevicesSupported()) return;

    const handleDeviceChange = () => {
      enumerateDevices();
    };

    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);

    return () => {
      navigator.mediaDevices.removeEventListener(
        "devicechange",
        handleDeviceChange,
      );
    };
  }, [enumerateDevices]);

  return {
    devices,
    isLoading,
    error,
    hasPermission,
    requestPermission,
    refresh,
  };
}

/**
 * Check if a specific device ID is still valid
 */
export function isDeviceAvailable(
  devices: MediaDevices,
  deviceId: string | null,
  kind: "audioinput" | "audiooutput" | "videoinput",
): boolean {
  if (!deviceId) return true; // null means default device

  const deviceList =
    kind === "audioinput"
      ? devices.audioInputs
      : kind === "audiooutput"
        ? devices.audioOutputs
        : devices.videoInputs;

  return deviceList.some((d) => d.deviceId === deviceId);
}

/**
 * Get the default device option
 */
export function getDefaultDeviceOption(
  kind: "audioinput" | "audiooutput" | "videoinput",
): MediaDeviceOption {
  const labels: Record<string, string> = {
    audioinput: "Default Microphone",
    audiooutput: "Default Speaker",
    videoinput: "Default Camera",
  };

  return {
    deviceId: "",
    label: labels[kind] ?? "Default Device",
    kind,
  };
}
