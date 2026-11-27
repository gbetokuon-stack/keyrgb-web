import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseGifDelays, sampleFrameToPalette, BUILTIN_EFFECTS, hsvToRgb,
} from '../js/gif.js';
import { LED_POSITIONS, SLOT_COUNT, GRID_SIZE } from '../js/keymap.js';

/** Minimal valid-ish GIF with two frames and two GCE delays. */
function makeGif(delays) {
  const b = [];
  b.push(...Array.from('GIF89a').map((c) => c.charCodeAt(0)));
  b.push(4, 0, 4, 0, 0, 0, 0); // logical screen descriptor, no global table
  for (const delay of delays) {
    b.push(0x21, 0xf9, 0x04, 0x00, delay & 0xff, (delay >> 8) & 0xff, 0x00, 0x00);
    b.push(0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0); // image descriptor
    b.push(0x08); // LZW min code size
    b.push(0x02, 0xaa, 0xbb, 0x00); // one data sub-block + terminator
  }
  b.push(0x3b);
  return Uint8Array.from(b);
}

test('GIF delay parser reads one delay per frame in centiseconds', () => {
  assert.deepEqual(parseGifDelays(makeGif([5, 10])), [50, 100]);
  assert.deepEqual(parseGifDelays(makeGif([1])), [10]);
  assert.deepEqual(parseGifDelays(new Uint8Array(5)), []);
});

test('LED positions cover every slot and stay inside the 21x8 grid', () => {
  assert.equal(LED_POSITIONS.length, SLOT_COUNT);
  const [w, h] = GRID_SIZE;
  for (const [x, y] of LED_POSITIONS) {
    assert.ok(x >= 0 && x < w, `x=${x}`);
    assert.ok(y >= 0 && y < h, `y=${y}`);
  }
});

test('GIF frame sampling maps grid pixels to the right LEDs', () => {
  const canvas = { width: 0, height: 0 };
  const ctx = {
    clearRect() {},
    drawImage() {},
    getImageData() {
      const [w, h] = GRID_SIZE;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        data[i * 4] = 10;
        data[i * 4 + 1] = 20;
        data[i * 4 + 2] = 30;
        data[i * 4 + 3] = 255;
      }
      const [x, y] = LED_POSITIONS[0];
      const o = (y * w + x) * 4;
      data[o] = 255; data[o + 1] = 0; data[o + 2] = 0;
      return { data };
    },
  };
  const palette = sampleFrameToPalette({}, canvas, ctx, 100);
  assert.equal(palette.length, SLOT_COUNT);
  assert.deepEqual(palette[0], [255, 0, 0]);
  assert.deepEqual(palette[1], [10, 20, 30]);
  const dimmed = sampleFrameToPalette({}, canvas, ctx, 50);
  assert.deepEqual(dimmed[0], [128, 0, 0]);
});

test('HSV helper and built-in effects generate valid palettes', () => {
  assert.deepEqual(hsvToRgb(0, 1, 1), [255, 0, 0]);
  assert.deepEqual(hsvToRgb(1 / 3, 1, 1), [0, 255, 0]);
  for (const effect of BUILTIN_EFFECTS) {
    assert.ok(effect.id && effect.name && effect.colors.length >= 2);
    for (const t of [0, 500, 3000]) {
      const palette = effect.makePalette(t, 7);
      assert.equal(palette.length, SLOT_COUNT);
      for (const rgb of palette) {
        assert.equal(rgb.length, 3);
        for (const v of rgb) assert.ok(v >= 0 && v <= 255, `${effect.id}: ${v}`);
      }
    }
  }
});
