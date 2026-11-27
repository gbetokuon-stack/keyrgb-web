// Reverse-engineered HID protocol for AULA F75 / LEOBOG Hi75 and their 2.4G dongle.
// References (read-only research, no code copied):
//  - SibteProf/keylux docs/PROTOCOL.md
//  - x0sman/better-hi75c-pro-driver docs/PROTOCOL.md
//  - NollieL/SignalRgb_CN_Key Leobog Hi75.js
//
// WebHID detail: sendFeatureReport()/sendReport() take data WITHOUT the leading
// report ID. The full on-wire report is [reportId, ...data].

export const VID_SINOWEALTH = 0x258a; // wired AULA F75 / LEOBOG Hi75
export const VID_COMPX = 0x3554;      // 2.4G receiver (FA09) / Bluetooth (FA07)
export const PID_RGB_WIRED = 0x010c;
export const PID_DONGLE_24G = 0xfa09;
export const PID_BLUETOOTH = 0xfa07;

export const FEATURE_ID = 0x06;
export const OUTPUT_ID = 0x13;

// Known-good lengths for the wired feature report (payload excluding report ID).
export const FEATURE_LENGTHS = [519, 512, 513, 520];

// Bytes 2..5 of the on-wire packet are 00 00 01 00. In WebHID the report ID
// (byte 0) is passed separately, so these become data[1..4].
const FEATURE_DATA = [0x00, 0x00, 0x01, 0x00];

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n))) & 0xff;
}

/**
 * WebHID's receiveFeatureReport() resolves with a DataView, which has no
 * .length/.subarray. Normalise every reply shape (DataView, typed array,
 * ArrayBuffer) to a Uint8Array without copying when possible.
 */
export function toBytes(data) {
  if (!data) return new Uint8Array(0);
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(0);
}

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || '').trim());
  if (!m) return [0, 0, 0];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('');
}

export function rgbToCss([r, g, b], alpha = 1) {
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${alpha})`;
}

// Scale brightness and turn disabled groups off.
export function applyBrightness(rgb, brightness, enabled) {
  if (!enabled) return [0, 0, 0];
  const factor = Math.max(0, Math.min(100, Number(brightness))) / 100;
  return rgb.map((v) => clampByte(v * factor));
}

/**
 * Build a wired HID feature report payload (no report ID).
 * Full packet on the wire: [0x06, cmd, 00 00 01 00, len_lo, len_hi, ...payload, padding]
 */
export function wiredReport(cmd, payload, length) {
  const total = length || 519;
  const data = new Uint8Array(total);
  data[0] = cmd;
  data.set(FEATURE_DATA, 1);
  const len = payload.length;
  data[5] = len & 0xff;
  data[6] = (len >> 8) & 0xff;
  data.set(payload.subarray(0, Math.min(payload.length, total - 7)), 7);
  return data;
}

/**
 * Static per-key frame: cmd 0x06, 384 bytes, planar R[128] G[128] B[128].
 * Survives a reboot. Do NOT stream with this command (repeated writes blank the board).
 */
export function wiredStaticFrame(palette, slotCount = 128, length) {
  const payload = new Uint8Array(slotCount * 3);
  for (let i = 0; i < slotCount; i++) {
    const rgb = palette[i] || [0, 0, 0];
    payload[i] = clampByte(rgb[0]);
    payload[slotCount + i] = clampByte(rgb[1]);
    payload[2 * slotCount + i] = clampByte(rgb[2]);
  }
  return wiredReport(0x06, payload, length);
}

/** Live framebuffer: cmd 0x08, 378 bytes = 126 interleaved RGB slots. */
export function wiredStreamFrame(palette, slotCount = 126, length) {
  const payload = new Uint8Array(slotCount * 3);
  for (let i = 0; i < slotCount; i++) {
    const rgb = palette[i] || [0, 0, 0];
    const o = i * 3;
    payload[o] = clampByte(rgb[0]);
    payload[o + 1] = clampByte(rgb[1]);
    payload[o + 2] = clampByte(rgb[2]);
  }
  return wiredReport(0x08, payload, length);
}

/** One solid colour on every key: cmd 0x0a, 512 bytes, interleaved. */
export function wiredSolidFrame(rgb, length) {
  const payload = new Uint8Array(512);
  for (let o = 0; o < 512; o += 3) {
    payload[o] = clampByte(rgb[0]);
    payload[o + 1] = clampByte(rgb[1]);
    payload[o + 2] = clampByte(rgb[2]);
  }
  return wiredReport(0x0a, payload, length);
}

/** Read the 128-byte lighting/config block: cmd 0x84. */
export function wiredReadConfigReport(length) {
  return wiredReport(0x84, new Uint8Array(128), length);
}

/** Write the config block: cmd 0x04, read-modify-write only. */
export function wiredWriteConfigReport(config128, length) {
  return wiredReport(0x04, config128.subarray(0, 128), length);
}

/** Read the firmware's LED table: cmd 0x83, 128 entries of 4 bytes. Read-only. */
export function wiredReadLedMapReport(length) {
  return wiredReport(0x83, new Uint8Array(512), length);
}

/**
 * Parse a 0x83 reply into 128 entries:
 *   [special, modifier, 0, usage]  (HID keyboard usage in byte 3)
 * `special` 0x0d = Fn, 0x07 = knob click; `modifier` is a HID modifier bitmask.
 * Accepts a DataView or a typed array. Returns [] when the reply is too short.
 */
export function parseLedMap(reply) {
  const bytes = toBytes(reply);
  if (bytes.length < 7 + 4 * 90) return [];

  // Reply header is [reportId?] 0x83 00 00 01 00 lenLo lenHi. Chrome keeps the
  // report ID as the first byte; other backends may strip it.
  let start = -1;
  if (bytes[1] === 0x83 && bytes[0] === FEATURE_ID) start = 8;
  else if (bytes[0] === 0x83) start = 7;
  if (start < 0) return [];

  const entries = [];
  for (let i = 0; i < 128; i++) {
    const o = start + i * 4;
    if (o + 4 > bytes.length) break;
    entries.push({
      special: bytes[o],
      modifier: bytes[o + 1],
      usage: bytes[o + 3],
    });
  }
  return entries;
}

/**
 * Locate a valid 128-byte config block (ends with 5A A5) in a feature reply.
 * Accepts a DataView or a typed array. Chrome's reply starts with the report
 * ID, so the payload is at offset 8; offset 7 covers backends that strip it.
 */
export function findConfigBlock(reply) {
  const bytes = toBytes(reply);
  if (bytes.length < 128) return null;
  const candidates = [8, 7, 0, bytes.length - 128];
  for (const start of candidates) {
    if (start < 0 || start + 128 > bytes.length) continue;
    const block = bytes.subarray(start, start + 128);
    if (block[126] === 0x5a && block[127] === 0xa5) return Uint8Array.from(block);
  }
  // Last resort: search anywhere for the signature.
  for (let i = 0; i + 128 <= bytes.length; i++) {
    if (bytes[i + 126] === 0x5a && bytes[i + 127] === 0xa5) {
      return Uint8Array.from(bytes.subarray(i, i + 128));
    }
  }
  return null;
}

export function isPerKeyMode(config) {
  return !!config && config[9] === 0x01 && config[10] === 0x15 && config[59] === 0x47;
}

/** Only change the three known mode bytes; keep everything else byte-for-byte. */
export function withPerKeyMode(config) {
  const out = Uint8Array.from(config.subarray(0, 128));
  out[9] = 0x01;
  out[10] = 0x15;
  out[59] = 0x47;
  return out;
}

/**
 * 2.4G frames: 20-byte output report 0x13.
 * [0x13, 0x88, totalChunks, chunkIndex, 16+chunkLen, ...14 payload bytes, checksum]
 * checksum = sum(bytes 0..18) mod 256.
 * Payload = repeated [R, G, B, keyCount, ...keyIndices].
 */
export function wirelessFrames(groups) {
  const payload = [];
  for (const g of groups) {
    const rgb = g.rgb || [0, 0, 0];
    const indices = g.indices || [];
    if (indices.length === 0) continue;
    payload.push(clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2]), indices.length & 0xff);
    for (const idx of indices) payload.push(idx & 0xff);
  }
  if (payload.length === 0) return [];

  const chunkSize = 14;
  const total = Math.ceil(payload.length / chunkSize);
  const frames = [];
  for (let i = 0; i < total; i++) {
    const chunk = payload.slice(i * chunkSize, (i + 1) * chunkSize);
    const data = new Uint8Array(19); // report ID omitted
    data[0] = 0x88;
    data[1] = total & 0xff;
    data[2] = i & 0xff;
    data[3] = 16 + chunk.length;
    data.set(chunk, 4);
    let sum = OUTPUT_ID;
    for (const b of data) sum += b;
    data[18] = sum & 0xff;
    frames.push(data);
  }
  return frames;
}

export function formatHex(bytes, max = 160) {
  const arr = Array.from(bytes.subarray(0, max));
  return arr.map((b) => b.toString(16).padStart(2, '0')).join(' ');
}
