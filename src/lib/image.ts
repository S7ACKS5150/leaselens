import type { GpsFix } from "../types";
import { sha256Blob } from "./hash";

export interface ProcessedImage {
  dataUrl: string;
  width: number;
  height: number;
  sha256: string;
  originalFileName: string;
  originalBytes: number;
}

const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.72;

async function loadBitmap(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = url;
  });
  return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

/** Hash original bytes, then downscale to a JPEG data URL for on-device storage and PDF thumbnails. */
export async function processCapture(file: File): Promise<ProcessedImage> {
  const sha256 = await sha256Blob(file);
  const bmp = await loadBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.w, bmp.h));
    const width = Math.max(1, Math.round(bmp.w * scale));
    const height = Math.max(1, Math.round(bmp.h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");
    ctx.drawImage(bmp.src, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    return { dataUrl, width, height, sha256, originalFileName: file.name || "capture.jpg", originalBytes: file.size };
  } finally {
    bmp.close();
  }
}

/** Optional browser geolocation. Resolves null if unavailable, denied, or timed out. */
export function captureGps(timeoutMs = 8000): Promise<GpsFix | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: Math.round(pos.coords.accuracy),
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}

export function formatGps(g: GpsFix | null): string {
  return g ? `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)} (±${g.accuracyM} m)` : "GPS not captured";
}
