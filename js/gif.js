// GIF library: decode frames with WebCodecs ImageDecoder (Chrome/Edge), sample
// them onto the LED grid, plus a few procedurally generated sample effects.
// Uploaded GIFs are stored locally in IndexedDB — no server, no account.

import { GRID_SIZE, LED_POSITIONS, SLOT_COUNT } from './keymap.js';

/** GIF Graphic Control Extension delays (in ms), one per image frame. */
export function parseGifDelays(bytes) {
  const delays = [];
  if (!bytes || bytes.length < 13) return delays;
  let p = 13; // skip header + logical screen descriptor
  const packed = bytes[10] || 0;
  if (packed & 0x80) p += 3 * (2 << (packed & 0x07)); // global colour table
  let pending = 100;
  let guard = 0;

  while (p < bytes.length && guard++ < 100000) {
    const b = bytes[p];
    if (b === 0x21) { // extension
      const label = bytes[p + 1];
      p += 2;
      if (label === 0xf9 && bytes[p] >= 4) {
        const raw = bytes[p + 2] | (bytes[p + 3] << 8);
        pending = raw > 0 ? raw * 10 : 100;
      }
      while (p < bytes.length && bytes[p] !== 0) p += bytes[p] + 1;
      p += 1;
    } else if (b === 0x2c) { // image descriptor
      delays.push(pending);
      pending = 100;
      p += 10; // descriptor bytes
      const localPacked = bytes[p - 1] || 0;
      if (localPacked & 0x80) p += 3 * (2 << (localPacked & 0x07));
      p += 1; // LZW minimum code size
      while (p < bytes.length && bytes[p] !== 0) p += bytes[p] + 1;
      p += 1;
    } else if (b === 0x3b) { // trailer
      break;
    } else {
      p += 1;
    }
  }
  return delays.length ? delays : [100];
}

export class GifSource {
  constructor(decoder, frameCount, delays) {
    this.decoder = decoder;
    this.frameCount = frameCount;
    this.delays = delays;
  }

  static async fromBlob(blob) {
    if (typeof ImageDecoder === 'undefined') {
      throw new Error('Trình duyệt không hỗ trợ ImageDecoder. Dùng Chrome/Edge bản mới.');
    }
    const data = await blob.arrayBuffer();
    const decoder = new ImageDecoder({ data, type: 'image/gif' });
    await decoder.tracks.ready;
    const frameCount = decoder.tracks.selectedTrack?.frameCount || 1;
    return new GifSource(decoder, frameCount, parseGifDelays(new Uint8Array(data)));
  }

  async decode(index) {
    const { image } = await this.decoder.decode({ frameIndex: index % this.frameCount });
    return image; // VideoFrame — caller must close()
  }

  delay(index) {
    return this.delays[index % this.delays.length] || 100;
  }
}

/** Sample a decoded frame into a per-LED palette using the physical LED grid. */
export function sampleFrameToPalette(image, canvas, ctx, brightness = 100) {
  const [w, h] = GRID_SIZE;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const factor = Math.max(0, Math.min(100, brightness)) / 100;
  const palette = new Array(SLOT_COUNT);
  for (let i = 0; i < SLOT_COUNT; i++) {
    const [px, py] = LED_POSITIONS[i] || [0, 0];
    const x = Math.max(0, Math.min(w - 1, px));
    const y = Math.max(0, Math.min(h - 1, py));
    const o = (y * w + x) * 4;
    palette[i] = [
      Math.round(pixels[o] * factor),
      Math.round(pixels[o + 1] * factor),
      Math.round(pixels[o + 2] * factor),
    ];
  }
  return palette;
}

export function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r, g, b;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q;
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

const scale = (rgb, k) => rgb.map((v) => Math.round(Math.max(0, Math.min(255, v * k))));

/** Procedural sample effects: makePalette(timeMs, frameIndex) -> palette. */
export const BUILTIN_EFFECTS = [
  {
    id: 'rainbow', name: 'Cầu vòng chảy', colors: ['#ff2d55', '#ffb300', '#00ff9d', '#00d4ff', '#7c5cff'],
    makePalette(t) {
      return LED_POSITIONS.map(([x]) => hsvToRgb((x / GRID_SIZE[0] + t / 4000) % 1, 0.9, 1));
    },
  },
  {
    id: 'wave', name: 'Sóng xanh', colors: ['#062b4d', '#00d4ff', '#ffffff'],
    makePalette(t) {
      const crest = ((t / 55) % 26) - 3;
      return LED_POSITIONS.map(([x]) => {
        const d = Math.min(Math.abs(x - crest), Math.abs(x - crest + 21), Math.abs(x - crest - 21));
        const k = Math.max(0.08, 1 - d / 3.5);
        return scale([0, 190, 255], k);
      });
    },
  },
  {
    id: 'fire', name: 'Lửa', colors: ['#7a0000', '#ff6a00', '#ffe66d'],
    makePalette(t, frame) {
      return LED_POSITIONS.map(([x, y], i) => {
        const flicker = 0.6 + 0.4 * Math.sin(t / 130 + i * 1.7 + x * 0.6);
        const height = Math.max(0, 6 - y);
        const k = Math.max(0, (height / 6) * flicker);
        return scale([255, Math.round(80 + 120 * (1 - height / 6)), 20], k);
      });
    },
  },
  {
    id: 'matrix', name: 'Matrix rain', colors: ['#003b16', '#00ff6a', '#d8ffe6'],
    makePalette(t) {
      return LED_POSITIONS.map(([x], i) => {
        const head = (Math.floor(t / 90) + i * 3) % 14;
        const d = Math.abs((x + (i % 5)) - (head % 21));
        const k = d < 1 ? 1 : d < 3 ? 0.45 : 0.06;
        return scale([0, 255, 110], k);
      });
    },
  },
  {
    id: 'sparkle', name: 'Lấp lánh', colors: ['#2b0b4d', '#b26bff', '#ffffff'],
    makePalette(t, frame) {
      return LED_POSITIONS.map(([x, y], i) => {
        const base = hsvToRgb((0.72 + x / 60) % 1, 0.7, 0.42);
        const twinkle = (Math.sin(i * 12.9898 + frame * 0.7) + 1) / 2;
        return twinkle > 0.93 ? [255, 255, 255] : base;
      });
    },
  },
  {
    id: 'breathe', name: 'Thở tím', colors: ['#1a0033', '#7c5cff', '#e0d4ff'],
    makePalette(t) {
      const k = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t / 520));
      return LED_POSITIONS.map(() => scale([124, 92, 255], k));
    },
  },
];

/* ---------- local GIF storage (IndexedDB) ---------- */

const DB_NAME = 'keyrgb';
const STORE = 'gifs';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveGif(record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listGifs() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.createdAt - a.createdAt));
    request.onerror = () => reject(request.error);
  });
}

export async function deleteGif(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
