import test from 'node:test';
import assert from 'node:assert/strict';

import {
  wiredReport, wiredStaticFrame, wiredStreamFrame, wiredSolidFrame,
  wiredReadConfigReport, wiredWriteConfigReport,
  findConfigBlock, isPerKeyMode, withPerKeyMode, wirelessFrames,
  hexToRgb, rgbToHex, applyBrightness, OUTPUT_ID,
} from '../js/protocol.js';
import {
  LED_SLOTS, GROUPS, defaultGroupSettings, buildPalette, groupPalette,
  paletteToColorGroups,
} from '../js/keymap.js';

test('wired report header: cmd / address / little-endian length / padding', () => {
  const payload = Uint8Array.from([1, 2, 3]);
  const data = wiredReport(0x08, payload, 519);
  assert.equal(data.length, 519);
  assert.equal(data[0], 0x08);
  assert.deepEqual(Array.from(data.subarray(1, 5)), [0x00, 0x00, 0x01, 0x00]);
  assert.equal(data[5], 3);
  assert.equal(data[6], 0);
  assert.equal(data[7], 1);
  assert.equal(data[8], 2);
  assert.equal(data[9], 3);
  assert.equal(data[10], 0); // zero padding
});

test('full wired packet matches the known SignalRGB header byte-for-byte', () => {
  const data = wiredStreamFrame(new Array(126).fill([0, 0, 0]), 126, 519);
  const full = [0x06, ...data];
  assert.deepEqual(full.slice(0, 8), [0x06, 0x08, 0x00, 0x00, 0x01, 0x00, 0x7a, 0x01]);
});

test('static frame is planar R[128] G[128] B[128] with cmd 0x06 and len 384', () => {
  const palette = new Array(128).fill([0, 0, 0]);
  palette[0] = [0x10, 0x20, 0x30];
  const data = wiredStaticFrame(palette, 128, 519);
  assert.equal(data[0], 0x06);
  assert.equal(data[5], 0x80);
  assert.equal(data[6], 0x01); // 0x0180 = 384
  assert.equal(data[7], 0x10);
  assert.equal(data[7 + 128], 0x20);
  assert.equal(data[7 + 256], 0x30);
});

test('stream frame is interleaved with cmd 0x08 and len 378', () => {
  const palette = new Array(126).fill([0, 0, 0]);
  palette[0] = [0x11, 0x22, 0x33];
  palette[1] = [0x44, 0x55, 0x66];
  const data = wiredStreamFrame(palette, 126, 519);
  assert.equal(data[0], 0x08);
  assert.equal(data[5], 0x7a);
  assert.equal(data[6], 0x01); // 0x017a = 378
  assert.deepEqual(Array.from(data.subarray(7, 13)), [0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
});

test('solid frame cmd 0x0a fills 512 bytes with the same RGB', () => {
  const data = wiredSolidFrame([0xff, 0x00, 0x7f], 519);
  assert.equal(data[0], 0x0a);
  assert.equal(data[5], 0x00);
  assert.equal(data[6], 0x02);
  assert.deepEqual(Array.from(data.subarray(7, 10)), [0xff, 0x00, 0x7f]);
  assert.deepEqual(Array.from(data.subarray(514, 517)), [0xff, 0x00, 0x7f]);
});

test('read command 0x84 and write command 0x04 use the same address', () => {
  const read = wiredReadConfigReport(519);
  assert.equal(read[0], 0x84);
  assert.equal(read[5], 0x80);
  assert.equal(read[6], 0x00); // 128 bytes
  const cfg = new Uint8Array(128);
  cfg[126] = 0x5a; cfg[127] = 0xa5;
  const write = wiredWriteConfigReport(cfg, 519);
  assert.equal(write[0], 0x04);
  assert.deepEqual(Array.from(write.subarray(7 + 126, 7 + 128)), [0x5a, 0xa5]);
});

test('config block discovery validates 5A A5 signature', () => {
  const reply = new Uint8Array(519);
  for (let i = 0; i < 128; i++) reply[7 + i] = i;
  reply[7 + 126] = 0x5a;
  reply[7 + 127] = 0xa5;
  const cfg = findConfigBlock(reply);
  assert.ok(cfg);
  assert.equal(cfg.length, 128);
  assert.equal(cfg[126], 0x5a);
  assert.equal(cfg[127], 0xa5);
  assert.equal(findConfigBlock(new Uint8Array(519)), null);

  // Chrome's receiveFeatureReport resolves with a DataView that keeps the
  // report ID as the first byte (offset 8 payload).
  const dvReply = new Uint8Array(519);
  dvReply[0] = 0x06;
  for (let i = 0; i < 128; i++) dvReply[8 + i] = i;
  dvReply[8 + 126] = 0x5a;
  dvReply[8 + 127] = 0xa5;
  const dvCfg = findConfigBlock(new DataView(dvReply.buffer));
  assert.ok(dvCfg);
  assert.equal(dvCfg[126], 0x5a);
  assert.equal(dvCfg[127], 0xa5);
});

test('per-key mode writes only the three known bytes', () => {
  const cfg = new Uint8Array(128).fill(0x42);
  cfg[126] = 0x5a; cfg[127] = 0xa5;
  assert.equal(isPerKeyMode(cfg), false);
  const modified = withPerKeyMode(cfg);
  assert.equal(isPerKeyMode(modified), true);
  assert.equal(modified[9], 0x01);
  assert.equal(modified[10], 0x15);
  assert.equal(modified[59], 0x47);
  assert.equal(modified[8], 0x42); // untouched
  assert.equal(modified[60], 0x42);
  assert.equal(modified[126], 0x5a);
  assert.equal(modified[127], 0xa5);
});

test('2.4G single-key frame: chunk header and checksum', () => {
  const frames = wirelessFrames([{ rgb: [0, 255, 255], indices: [0x37] }]);
  assert.equal(frames.length, 1);
  const f = frames[0];
  assert.equal(f.length, 19); // report ID 0x13 omitted by WebHID
  assert.equal(f[0], 0x88);
  assert.equal(f[1], 1);  // total chunks
  assert.equal(f[2], 0);  // chunk index
  assert.equal(f[3], 16 + 5);
  assert.deepEqual(Array.from(f.subarray(4, 9)), [0, 255, 255, 1, 0x37]);
  let sum = OUTPUT_ID;
  for (const b of f.subarray(0, 18)) sum += b;
  assert.equal(f[18], sum & 0xff);
});

test('2.4G full board splits into six 14-byte chunks', () => {
  const indices = Array.from({ length: 80 }, (_, i) => i);
  const frames = wirelessFrames([{ rgb: [255, 255, 255], indices }]);
  assert.equal(frames.length, 6);
  for (let i = 0; i < frames.length; i++) {
    assert.equal(frames[i][1], 6);
    assert.equal(frames[i][2], i);
    assert.equal(frames[i][3], 0x1e); // 16 + 14
  }
});

test('colour helpers and brightness', () => {
  assert.deepEqual(hexToRgb('#ff8000'), [255, 128, 0]);
  assert.equal(rgbToHex([255, 128, 0]), '#ff8000');
  assert.deepEqual(applyBrightness([100, 200, 50], 50, true), [50, 100, 25]);
  assert.deepEqual(applyBrightness([100, 200, 50], 50, false), [0, 0, 0]);
});

test('keymap groups map keys to the right palette entries', () => {
  const settings = defaultGroupSettings();
  settings.other.enabled = false;
  for (const g of GROUPS) settings[g.id].brightness = 100; // compare raw group colours
  const palette = buildPalette(settings, hexToRgb, applyBrightness);
  assert.equal(palette.length, LED_SLOTS.length);
  const nameToColor = (name) => {
    const slot = LED_SLOTS.find((s) => s.name === name);
    return rgbToHex(palette[slot.index]);
  };
  assert.equal(nameToColor('ESC'), settings.escape.color.toLowerCase());
  assert.equal(nameToColor('Q'), settings.alpha.color.toLowerCase());
  assert.equal(nameToColor('W'), settings.wasd.color.toLowerCase()); // WASD overrides alpha
  assert.equal(nameToColor('F1'), settings.function.color.toLowerCase());
  assert.equal(nameToColor('SPACE'), settings.space.color.toLowerCase());
  assert.equal(nameToColor('NULL1'), '#000000'); // disabled group
});

test('per-key override wins over the group colour', () => {
  const settings = defaultGroupSettings();
  for (const g of GROUPS) settings[g.id].brightness = 100;
  const overrides = { '8': { color: '#ff0000', brightness: 100, enabled: true } }; // LED 8 = Q
  const palette = buildPalette(settings, hexToRgb, applyBrightness, overrides);
  const q = LED_SLOTS.find((s) => s.name === 'Q').index;
  const w = LED_SLOTS.find((s) => s.name === 'W').index;
  assert.equal(rgbToHex(palette[q]), '#ff0000');
  assert.equal(rgbToHex(palette[w]), settings.wasd.color.toLowerCase());
});

test('2.4G colour grouping includes per-key overrides', () => {
  const settings = defaultGroupSettings();
  for (const g of GROUPS) settings[g.id].brightness = 100;
  const overrides = { '8': { color: '#ff0000', brightness: 100 } };
  const palette = buildPalette(settings, hexToRgb, applyBrightness, overrides);
  const groups = paletteToColorGroups(palette);
  const red = groups.find((g) => g.rgb[0] > 0 && g.rgb[1] === 0 && g.rgb[2] === 0);
  assert.ok(red);
  assert.ok(red.indices.includes(8));
});

test('wireless grouping only includes lit keys of enabled groups', () => {
  const settings = defaultGroupSettings();
  settings.other.enabled = false;
  const palette = buildPalette(settings, hexToRgb, applyBrightness);
  const groups = groupPalette(palette, settings);
  const ids = new Set(groups.map((g) => g.rgb.join(',')));
  assert.ok(groups.length > 0);
  assert.ok(groups.length <= GROUPS.length);
  for (const g of groups) {
    assert.ok(g.indices.length > 0);
    assert.ok(g.rgb.some((v) => v > 0));
    assert.ok(ids.has(g.rgb.join(',')));
  }
});
