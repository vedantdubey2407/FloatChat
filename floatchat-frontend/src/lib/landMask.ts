/**
 * Coarse water mask from the earth-water texture (white = ocean, black = land),
 * used to keep simulated floats off the continents.
 */

export type WaterTest = (lat: number, lng: number) => boolean;

const MASK_URL = '/textures/earth-water.png';
const W = 720;
const H = 360;

let maskPromise: Promise<WaterTest> | null = null;

export function loadWaterMask(): Promise<WaterTest> {
  if (maskPromise) return maskPromise;
  maskPromise = new Promise<WaterTest>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return resolve(() => true);
      ctx.drawImage(img, 0, 0, W, H);
      const pixels = ctx.getImageData(0, 0, W, H).data;
      resolve((lat, lng) => {
        const x = Math.min(W - 1, Math.max(0, Math.round(((lng + 180) / 360) * (W - 1))));
        const y = Math.min(H - 1, Math.max(0, Math.round(((90 - lat) / 180) * (H - 1))));
        return pixels[(y * W + x) * 4] > 127;
      });
    };
    img.onerror = () => resolve(() => true); // fail open: show everything
    img.src = MASK_URL;
  });
  return maskPromise;
}
