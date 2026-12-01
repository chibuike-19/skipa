// The camera and read loop (brief §11.1, §11.4): back camera at 1280×720, a centre crop of each
// frame, at most 15 detections a second, frames paced by requestVideoFrameCallback where the
// browser has it. Reads go through ScanGate. Nothing is recorded or sent: frames stay in memory.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import { createDetector } from './detector.ts';
import { ScanGate } from './scan-gate.ts';

/** no-reader: the camera works but the barcode reader couldn't load (offline, never cached). */
export type CameraState = 'starting' | 'ready' | 'denied' | 'none' | 'no-reader';

/** 15 detections a second at most. */
export const MIN_DETECT_GAP_MS = 1000 / 15;
/** Share of the frame read: the middle, where the guide is (a wide strip for 1D barcodes). */
export const BARCODE_CROP = { w: 0.8, h: 0.45 };
/** A square for QR codes. */
export const QR_CROP = { w: 0.7, h: 0.7 };

interface TorchTrack extends MediaStreamTrack {
  getCapabilities(): MediaTrackCapabilities & { torch?: boolean };
}

/** Safari before 15.4 and some Android WebViews have no requestVideoFrameCallback. */
type MaybeFrameCallbacks = Partial<
  Pick<HTMLVideoElement, 'requestVideoFrameCallback' | 'cancelVideoFrameCallback'>
>;

export interface ScannerHandle {
  /** Attach to the <video> the Scanner shows. */
  video: RefObject<HTMLVideoElement | null>;
  camera: CameraState;
  /** Only set when the camera reports a torch. */
  torch: { on: boolean; onToggle: () => void } | undefined;
  /** True while a read is being confirmed (the line in the guide). */
  reading: boolean;
  /** Let the same barcode in again straight away (after Undo or a sheet). */
  resetGate: () => void;
}

export function useScanner({
  formats,
  crop = BARCODE_CROP,
  enabled,
  paused,
  onCode,
}: {
  /** BarcodeDetector format names: the shopper's EAN/UPC set, or ['qr_code'] at the exit. */
  formats: readonly string[];
  /** Share of the frame read, centred on the guide. */
  crop?: { w: number; h: number };
  /** False until the screen is ready to read (catalogue loaded, connection up…). */
  enabled: boolean;
  /** A sheet or tour is open: keep the camera, stop reading. */
  paused: boolean;
  onCode: (code: string, format: string, readAt: number) => void;
}): ScannerHandle {
  // One string, so a new array with the same formats doesn't restart the camera.
  const formatKey = formats.join(',');
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<CameraState>('starting');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [reading, setReading] = useState(false);
  const gate = useRef(new ScanGate());
  const track = useRef<TorchTrack | null>(null);
  const live = useRef({ paused, onCode });
  useEffect(() => {
    live.current = { paused, onCode };
  });

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    // A function, so checks after an await read the current value.
    const isStopped = (): boolean => stopped;
    let stream: MediaStream | undefined;
    let frame: number | undefined;
    let lastDetect = 0;
    let readingTimer: ReturnType<typeof setTimeout> | undefined;
    const isPaused = (): boolean => live.current.paused;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    async function start(): Promise<void> {
      if (!('mediaDevices' in navigator)) {
        setCamera('none');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (error) {
        setCamera(
          error instanceof DOMException && error.name === 'NotFoundError' ? 'none' : 'denied',
        );
        return;
      }
      const el = video.current;
      if (stopped || el === null) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      const [t] = stream.getVideoTracks() as TorchTrack[];
      track.current = t ?? null;
      setTorchAvailable(t?.getCapabilities().torch === true);
      el.srcObject = stream;
      await el.play().catch(() => undefined);
      setCamera('ready');
      let detector;
      try {
        detector = await createDetector(formatKey.split(','));
      } catch {
        setCamera('no-reader');
        return;
      }
      if (isStopped()) return;

      const frames = el as MaybeFrameCallbacks;
      const next = (): void => {
        if (stopped) return;
        frame =
          frames.requestVideoFrameCallback === undefined
            ? requestAnimationFrame(() => void tick())
            : frames.requestVideoFrameCallback.call(el, () => void tick());
      };
      const tick = async (): Promise<void> => {
        const now = performance.now();
        if (isPaused() || now - lastDetect < MIN_DETECT_GAP_MS || el.videoWidth === 0) {
          next();
          return;
        }
        lastDetect = now;
        const sw = Math.round(el.videoWidth * crop.w);
        const sh = Math.round(el.videoHeight * crop.h);
        canvas.width = sw;
        canvas.height = sh;
        ctx?.drawImage(
          el,
          (el.videoWidth - sw) / 2,
          (el.videoHeight - sh) / 2,
          sw,
          sh,
          0,
          0,
          sw,
          sh,
        );
        const found = await detector.detect(canvas).catch(() => []);
        for (const { rawValue, format } of found) {
          setReading(true);
          if (readingTimer !== undefined) clearTimeout(readingTimer);
          readingTimer = setTimeout(() => {
            setReading(false);
          }, 300);
          const accepted = gate.current.read(rawValue, now);
          // A sheet may have opened while the frame was being read.
          if (accepted !== null && !isPaused()) {
            live.current.onCode(accepted, format, now);
            break;
          }
        }
        next();
      };
      next();
    }
    const el = video.current;
    void start();
    return () => {
      stopped = true;
      if (frame !== undefined) {
        (el as MaybeFrameCallbacks | null)?.cancelVideoFrameCallback?.call(el, frame);
        cancelAnimationFrame(frame);
      }
      if (readingTimer !== undefined) clearTimeout(readingTimer);
      for (const t of stream?.getTracks() ?? []) t.stop();
      track.current = null;
    };
  }, [enabled, video, formatKey, crop.w, crop.h]);

  const toggleTorch = useCallback(() => {
    const t = track.current;
    if (t === null) return;
    const on = !torchOn;
    void t
      .applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
      .then(() => {
        setTorchOn(on);
      })
      .catch(() => {
        setTorchAvailable(false);
      });
  }, [torchOn]);

  const resetGate = useCallback(() => {
    gate.current.reset();
  }, []);

  return {
    video,
    camera,
    torch: torchAvailable ? { on: torchOn, onToggle: toggleTorch } : undefined,
    reading,
    resetGate,
  };
}
