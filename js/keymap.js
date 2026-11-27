// LED index map for the 75% AULA F75 / LEOBOG Hi75 family.
// Indices follow the firmware's column-major key-matrix order (6 rows per column).
// Wired frames have 128 slots, live frames 126; only 0..89 are real on the F75.
//
// This default table is verified against the firmware's own LED table
// (command 0x83, 4 bytes per entry, HID usage in byte 3). At runtime the app
// reads that table again and relabels slots via applyLedMap(), so other
// firmwares (Hi75, ISO variants) match their own board.
//
// 53 = Fn (special code 0x0d), 84 = knob click (special code 0x07),
// 75/76 = ISO-only variants, 90..127 = unused.
const SLOT_NAMES = [
  'ESC', '~', 'TAB', 'CAPS LOCK', 'SHIFT', 'CTRL', 'NULL1',
  '1', 'Q', 'A', 'Z', 'WIN',
  'F1', '2', 'W', 'S', 'X', 'ALT',
  'F2', '3', 'E', 'D', 'C', 'NULL2',
  'F3', '4', 'R', 'F', 'V', 'NULL3',
  'F4', '5', 'T', 'G', 'B', 'SPACE',
  'F5', '6', 'Y', 'H', 'N', 'NULL4',
  'F6', '7', 'U', 'J', 'M', 'NULL5',
  'F7', '8', 'I', 'K', ',', 'FN',
  'F8', '9', 'O', 'L', '.', 'CTRL_R',
  'F9', '0', 'P', ';', '/', 'NULL6',
  'F10', '-', '[', "'", 'SHIFT_R', 'NULL7',
  'F11', '=', ']', 'ISO1', 'ISO2', 'left',
  'F12', 'BACK', '\\', 'ENTER', 'UP', 'DOWN',
  'KNOB', 'DEL', 'PGUP', 'PGDN', 'END', 'RIGHT',
  'NULL8', 'NULL9', 'NULL10', 'NULL11', 'NULL12', 'NULL13',
];

export const GROUPS = [
  { id: 'alpha',      label: 'Chữ cái A–Z',        color: '#00ff9d', desc: 'Q W E R T Y U I O P A S D F G H J K L Z X C V B N M' },
  { id: 'wasd',       label: 'WASD',               color: '#ff2d95', desc: 'W A S D — nhóm chơi game' },
  { id: 'numbers',    label: 'Hàng số',            color: '#ffb300', desc: '` 1 2 3 4 5 6 7 8 9 0 - =' },
  { id: 'function',   label: 'Hàng F1–F12',        color: '#7c5cff', desc: 'F1 đến F12' },
  { id: 'arrows',     label: 'Mũi tên',            color: '#00d4ff', desc: '← ↑ ↓ →' },
  { id: 'modifiers',  label: 'Ctrl / Shift / Alt / Win / Fn', color: '#ff5a36', desc: 'Các phím Modifier' },
  { id: 'editing',    label: 'Tab / Caps / Enter / Del / PgUp…', color: '#ffd166', desc: 'Các phím điều khiển & điều hướng' },
  { id: 'punctuation',label: 'Dấu câu / ký hiệu',  color: '#36f5c9', desc: "[ ] \\ ; ' , . /" },
  { id: 'space',      label: 'Space',              color: '#ffffff', desc: 'Phím cách' },
  { id: 'escape',     label: 'Esc',                color: '#ff2d55', desc: 'Phím Escape' },
  { id: 'other',      label: 'Khác / LED trống',  color: '#404040', desc: 'Các slot không xác định' },
];

export const LED_SLOTS = SLOT_NAMES.map((name, index) => ({
  index,
  name,
  group: groupForName(name),
}));

export const SLOT_COUNT = LED_SLOTS.length;

/**
 * Physical position of each LED, derived from the firmware matrix:
 * slot = column * 6 + row (column-major). A 75% board is 15 columns x 6 rows,
 * which is also the aspect ratio used to sample GIF frames.
 */
export const GRID_SIZE = [15, 6];
export const LED_POSITIONS = Array.from({ length: 96 }, (_, i) => [
  Math.min(GRID_SIZE[0] - 1, Math.floor(i / 6)),
  i % 6,
]);

function groupForName(name) {
  if (/^NULL/.test(name) || /^ISO/.test(name)) return 'other';
  if (/^F([1-9]|1[0-2])$/.test(name)) return 'function';
  if (['CTRL', 'CTRL_R', 'SHIFT', 'SHIFT_R', 'ALT', 'WIN', 'FN', 'KNOB'].includes(name)) return 'modifiers';
  if (['left', 'UP', 'DOWN', 'RIGHT'].includes(name)) return 'arrows';
  if (name === 'SPACE') return 'space';
  if (name === 'ESC') return 'escape';
  if (['W', 'A', 'S', 'D'].includes(name)) return 'wasd';
  if (/^[A-Z]$/.test(name)) return 'alpha';
  if (name === '~' || /^[0-9]$/.test(name) || ['-', '='].includes(name)) return 'numbers';
  if (['TAB', 'CAPS LOCK', 'BACK', '\\', 'ENTER', 'DEL', 'END', 'PGUP', 'PGDN'].includes(name)) return 'editing';
  if (['[', ']', "'", '/', ';', ',', '.'].includes(name)) return 'punctuation';
  return 'other';
}

/**
 * Visual 75% layout. Each entry is an LED index; null = gap.
 * Keys are labelled from LED_SLOTS so the preview matches the palette exactly.
 */
export const PREVIEW_ROWS = [
  [0, null, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72, 78, null, 84],
  [1, 7, 13, 19, 25, 31, 37, 43, 49, 55, 61, 67, 73, 79, null, 85],
  [2, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74, 80, null, 86],
  [3, 9, 15, 21, 27, 33, 39, 45, 51, 57, 63, 69, 81, null, 87],
  [4, 10, 16, 22, 28, 34, 40, 46, 52, 58, 64, 70, null, 82, 88],
  [5, 11, 17, 35, 53, 59, null, 77, 83, 89],
];

/**
 * Turn group settings into a palette indexed by LED index.
 * groupSettings = { [groupId]: { color:'#rrggbb', brightness:0..100, enabled:bool } }
 */
export function buildPalette(groupSettings, hexToRgb, applyBrightness, keyOverrides = null) {
  const palette = new Array(SLOT_COUNT).fill([0, 0, 0]);
  for (const slot of LED_SLOTS) {
    // A per-key override wins over the group colour.
    const override = keyOverrides && keyOverrides[String(slot.index)];
    if (override && override.enabled !== false) {
      palette[slot.index] = applyBrightness(
        hexToRgb(override.color), override.brightness ?? 100, true,
      );
      continue;
    }
    const setting = groupSettings[slot.group] || groupSettings.other;
    if (!setting || !setting.enabled) {
      palette[slot.index] = [0, 0, 0];
      continue;
    }
    palette[slot.index] = applyBrightness(hexToRgb(setting.color), setting.brightness, true);
  }
  return palette;
}

/** Group LED indices for the wireless (2.4G) grouped-payload format. */
export function groupPalette(palette, groupSettings) {
  const result = [];
  for (const group of GROUPS) {
    const setting = groupSettings[group.id];
    if (!setting || !setting.enabled) continue;
    const indices = LED_SLOTS
      .filter((slot) => slot.group === group.id)
      .map((slot) => slot.index)
      .filter((idx) => palette[idx] && palette[idx].some((v) => v > 0));
    if (!indices.length) continue;
    // Quantise to the coarse palette the firmware expects (~4-5 levels).
    const rgb = palette[indices[0]].map((v) => quantise(v));
    result.push({ rgb, indices });
  }
  return result;
}

export function quantise(v) {
  const levels = [0, 0x33, 0x66, 0xb2, 0xff];
  let best = levels[0];
  let bestDist = Infinity;
  for (const level of levels) {
    const d = Math.abs(level - v);
    if (d < bestDist) { bestDist = d; best = level; }
  }
  return best || (v > 0 ? 0x33 : 0); // never let a lit key quantise to black
}

/**
 * Group lit keys by their final colour (not by preset group), for the 2.4G
 * "[R,G,B,count,indices...]" payload. This is what makes per-key overrides
 * work over the dongle too. Quantising keeps the number of groups small.
 */
export function paletteToColorGroups(palette) {
  const byColor = new Map();
  for (const slot of LED_SLOTS) {
    const rgb = palette[slot.index] || [0, 0, 0];
    if (!rgb.some((v) => v > 0)) continue;
    const q = rgb.map(quantise);
    const key = q.join(',');
    if (!byColor.has(key)) byColor.set(key, { rgb: q, indices: [] });
    byColor.get(key).indices.push(slot.index);
  }
  return [...byColor.values()];
}

/* ---------- firmware LED table (command 0x83, read-only) ---------- */

// HID keyboard usage id -> label used by the preview and the group rules.
const USAGE_NAMES = {
  0x04: 'A', 0x05: 'B', 0x06: 'C', 0x07: 'D', 0x08: 'E', 0x09: 'F', 0x0a: 'G',
  0x0b: 'H', 0x0c: 'I', 0x0d: 'J', 0x0e: 'K', 0x0f: 'L', 0x10: 'M', 0x11: 'N',
  0x12: 'O', 0x13: 'P', 0x14: 'Q', 0x15: 'R', 0x16: 'S', 0x17: 'T', 0x18: 'U',
  0x19: 'V', 0x1a: 'W', 0x1b: 'X', 0x1c: 'Y', 0x1d: 'Z',
  0x1e: '1', 0x1f: '2', 0x20: '3', 0x21: '4', 0x22: '5', 0x23: '6',
  0x24: '7', 0x25: '8', 0x26: '9', 0x27: '0',
  0x28: 'ENTER', 0x29: 'ESC', 0x2a: 'BACK', 0x2b: 'TAB', 0x2c: 'SPACE',
  0x2d: '-', 0x2e: '=', 0x2f: '[', 0x30: ']', 0x31: '\\', 0x32: 'ISO1',
  0x33: ';', 0x34: "'", 0x35: '~', 0x36: ',', 0x37: '.', 0x38: '/',
  0x39: 'CAPS LOCK',
  0x3a: 'F1', 0x3b: 'F2', 0x3c: 'F3', 0x3d: 'F4', 0x3e: 'F5', 0x3f: 'F6',
  0x40: 'F7', 0x41: 'F8', 0x42: 'F9', 0x43: 'F10', 0x44: 'F11', 0x45: 'F12',
  0x49: 'INSERT', 0x4a: 'HOME', 0x4b: 'PGUP', 0x4c: 'DEL', 0x4d: 'END',
  0x4e: 'PGDN', 0x4f: 'RIGHT', 0x50: 'left', 0x51: 'DOWN', 0x52: 'UP',
  0x64: 'ISO2',
};

const MODIFIER_NAMES = {
  0x01: 'CTRL', 0x02: 'SHIFT', 0x04: 'ALT', 0x08: 'WIN',
  0x10: 'CTRL_R', 0x20: 'SHIFT_R', 0x40: 'ALT_R', 0x80: 'WIN_R',
};

const SPECIAL_NAMES = { 0x0d: 'FN', 0x07: 'KNOB' };

export function ledEntryName(entry, index) {
  if (!entry) return 'NULL' + index;
  if (SPECIAL_NAMES[entry.special]) return SPECIAL_NAMES[entry.special];
  if (entry.modifier) return MODIFIER_NAMES[entry.modifier] || ('NULL' + index);
  if (entry.usage) return USAGE_NAMES[entry.usage] || 'NULL' + index;
  return 'NULL' + index;
}

/**
 * Replace the built-in labels with the board's own LED table. Requires a
 * plausible map (>= 40 recognised keys) so a corrupt read never blanks the UI.
 */
export function applyLedMap(entries) {
  if (!Array.isArray(entries) || entries.length < 90) return { applied: false, known: 0 };
  const names = entries.slice(0, SLOT_COUNT).map((e, i) => ledEntryName(e, i));
  const known = names.filter((n) => !/^NULL/.test(n)).length;
  if (known < 40) return { applied: false, known };
  names.forEach((name, i) => {
    LED_SLOTS[i].name = name;
    LED_SLOTS[i].group = groupForName(name);
  });
  return { applied: true, known };
}

export function defaultGroupSettings() {
  const settings = {};
  for (const group of GROUPS) {
    settings[group.id] = { color: group.color, brightness: 80, enabled: group.id !== 'other' };
  }
  return settings;
}
