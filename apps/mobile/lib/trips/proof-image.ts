import { decode } from 'jpeg-js';
import { encode } from 'fast-png';
import { fromByteArray, toByteArray } from 'base64-js';

export const proofBands = 12;
type Pixels = { width: number; height: number; data: Uint8Array };

export function readProof(base64: string): Pixels {
  if (base64.length > 24_000_000) throw new Error('Photo too large');
  const { data, width, height } = decode(toByteArray(base64), {
    useTArray: true,
    maxResolutionInMP: 24,
    maxMemoryUsageInMB: 192,
  });
  const scale = Math.min(1, 1400 / Math.max(width, height));
  const w = Math.max(1, Math.floor(width * scale)),
    h = Math.max(1, Math.floor(height * scale));
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const src = 4 * (Math.floor((y * height) / h) * width + Math.floor((x * width) / w));
      pixels.set(data.subarray(src, src + 4), 4 * (y * w + x));
    }
  return { width: w, height: h, data: pixels };
}

export function proofPng(photo: Pixels, bands: readonly number[]) {
  const { width, height } = photo;
  const data = photo.data.slice();
  for (const band of bands) {
    const start = Math.floor((height * band) / proofBands);
    const end = Math.ceil((height * (band + 1)) / proofBands);
    for (let p = start * width * 4; p < end * width * 4; p += 4) {
      data.fill(0, p, p + 3);
      data[p + 3] = 255;
    }
  }
  return fromByteArray(encode({ width, height, data, channels: 4 }));
}
