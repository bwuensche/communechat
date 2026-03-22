import { useState, useRef, useCallback } from "react";

interface RecorderOptions {
  duration: number; // seconds
  width?: number;
  height?: number;
  frameRate?: number;
}

interface RecorderState {
  isRecording: boolean;
  progress: number; // 0-1
  blob: Blob | null;
  error: string | null;
}

const MAX_DURATION = 30;
const DEFAULT_FRAME_RATE = 30;

export function useSvgRecorder() {
  const [state, setState] = useState<RecorderState>({
    isRecording: false,
    progress: 0,
    blob: null,
    error: null,
  });
  const recorderRef = useRef<MediaRecorder | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);

  const startRecording = useCallback(
    (svgElement: SVGSVGElement, options: RecorderOptions) => {
      const { duration, frameRate = DEFAULT_FRAME_RATE } = options;
      const clampedDuration = Math.min(duration, MAX_DURATION);

      // Get SVG dimensions
      const bbox = svgElement.getBoundingClientRect();
      const width = options.width || Math.round(bbox.width) || 400;
      const height = options.height || Math.round(bbox.height) || 300;

      // Create offscreen canvas
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvasRef.current = canvas;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setState((s) => ({ ...s, error: "Canvas context unavailable" }));
        return;
      }

      // Set up MediaRecorder
      const stream = canvas.captureStream(frameRate);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType });
      } catch {
        setState((s) => ({ ...s, error: "MediaRecorder not supported" }));
        return;
      }
      recorderRef.current = recorder;

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        setState({ isRecording: false, progress: 1, blob, error: null });
      };

      recorder.onerror = () => {
        setState((s) => ({
          ...s,
          isRecording: false,
          error: "Recording failed",
        }));
      };

      // Start recording
      setState({ isRecording: true, progress: 0, blob: null, error: null });
      recorder.start(100); // collect data every 100ms
      startTimeRef.current = performance.now();

      // Frame capture loop
      const captureFrame = () => {
        const elapsed = (performance.now() - startTimeRef.current) / 1000;
        const progress = Math.min(elapsed / clampedDuration, 1);
        setState((s) => ({ ...s, progress }));

        if (elapsed >= clampedDuration) {
          recorder.stop();
          return;
        }

        // Serialize current SVG state and draw to canvas
        const serializer = new XMLSerializer();
        const svgString = serializer.serializeToString(svgElement);
        const svgBlob = new Blob([svgString], {
          type: "image/svg+xml;charset=utf-8",
        });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = () => {
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          URL.revokeObjectURL(url);
          rafRef.current = requestAnimationFrame(captureFrame);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          rafRef.current = requestAnimationFrame(captureFrame);
        };
        img.src = url;
      };

      rafRef.current = requestAnimationFrame(captureFrame);
    },
    [],
  );

  const stopRecording = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  const reset = useCallback(() => {
    setState({ isRecording: false, progress: 0, blob: null, error: null });
  }, []);

  return { ...state, startRecording, stopRecording, reset };
}
