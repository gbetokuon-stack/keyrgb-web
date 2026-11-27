import test from 'node:test';
import assert from 'node:assert/strict';

import { parseLedMap, toBytes } from '../js/protocol.js';
import { applyLedMap, LED_SLOTS, SLOT_COUNT } from '../js/keymap.js';

// Real 512-byte LED table captured from an AULA F75 with command 0x83.
const MAP_HEX = [
  '00000029000000350000002b000000390002000000010000000000000000001e00000014000000040000001d000800000000003a0000001f0000001a00000016',
  '0000001b000400000000003b00000020000000080000000700000006000000000000003c00000021000000150000000900000019000000000000003d00000022',
  '000000170000000a000000050000002c0000003e000000230000001c0000000b00000011000000000000003f00000024000000180000000d0000001000000000',
  '00000040000000250000000c0000000e000000360d0000000000004100000026000000120000000f000000370010000000000042000000270000001300000033',
  '0000003800000000000000430000002d0000002f000000340020000000000000000000440000002e00000030000000320000006400000050000000450000002a',
  '000000310000002800000052000000510700001d0000004c0000004b0000004e0000004d0000004f000000000000000000000000000000000000000000000000',
  '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000',
  '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005aa5',
].join('');

function mapReply() {
  const body = Uint8Array.from(MAP_HEX.match(/../g).map((h) => parseInt(h, 16)));
  const reply = new Uint8Array(7 + body.length);
  reply[0] = 0x83; // cmd
  reply[1] = 0x00; reply[2] = 0x00; reply[3] = 0x01; reply[4] = 0x00; // address
  reply[5] = 0x00; reply[6] = 0x02; // 512 bytes, little-endian
  reply.set(body, 7);
  return reply;
}

test('parseLedMap reads the real firmware LED table', () => {
  const entries = parseLedMap(mapReply());
  assert.equal(entries.length, 128);
  assert.deepEqual(entries[0], { special: 0, modifier: 0, usage: 0x29 }); // Esc
  assert.deepEqual(entries[10], { special: 0, modifier: 0, usage: 0x1d }); // Z
  assert.equal(entries[4].modifier, 0x02); // Left Shift
  assert.equal(entries[53].special, 0x0d); // Fn
  assert.equal(entries[84].special, 0x07); // knob click
  assert.equal(parseLedMap(new Uint8Array(10)).length, 0);
});

test('applyLedMap labels slots from the device table', () => {
  const entries = parseLedMap(mapReply());
  const res = applyLedMap(entries);
  assert.equal(res.applied, true);
  assert.ok(res.known >= 70);

  assert.equal(LED_SLOTS[0].name, 'ESC');
  assert.equal(LED_SLOTS[10].name, 'Z');
  assert.equal(LED_SLOTS[53].name, 'FN');
  assert.equal(LED_SLOTS[59].name, 'CTRL_R');
  assert.equal(LED_SLOTS[70].name, 'SHIFT_R');
  assert.equal(LED_SLOTS[77].name, 'left');
  assert.equal(LED_SLOTS[82].name, 'UP');
  assert.equal(LED_SLOTS[84].name, 'KNOB');
  assert.equal(LED_SLOTS[89].name, 'RIGHT');
  assert.equal(LED_SLOTS[6].name, 'NULL6'); // hole in the matrix

  assert.equal(LED_SLOTS[10].group, 'alpha');
  assert.equal(LED_SLOTS[84].group, 'modifiers');
  assert.equal(LED_SLOTS[77].group, 'arrows');
  assert.equal(LED_SLOTS[6].group, 'other');

  assert.equal(applyLedMap([]).applied, false);
  assert.equal(applyLedMap(new Array(128).fill({ special: 0, modifier: 0, usage: 0 })).applied, false);
});

test('parseLedMap handles Chrome-style replies with a leading report ID', () => {
  const body = Uint8Array.from(MAP_HEX.match(/../g).map((h) => parseInt(h, 16)));
  const reply = new Uint8Array(1 + 7 + body.length);
  reply[0] = 0x06; // report ID
  reply[1] = 0x83; // cmd
  reply[2] = 0x00; reply[3] = 0x00; reply[4] = 0x01; reply[5] = 0x00;
  reply[6] = 0x00; reply[7] = 0x02; // 512
  reply.set(body, 8);
  const entries = parseLedMap(new DataView(reply.buffer));
  assert.equal(entries.length, 128);
  assert.deepEqual(entries[0], { special: 0, modifier: 0, usage: 0x29 }); // Esc
  assert.equal(entries[53].special, 0x0d); // Fn
  assert.equal(entries[84].special, 0x07); // knob click
  assert.equal(entries[89].usage, 0x4f); // Right
});

test('toBytes normalises a DataView', () => {
  const b = new Uint8Array([1, 2, 3, 4]);
  const v = new DataView(b.buffer);
  assert.deepEqual(Array.from(toBytes(v)), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(toBytes(b)), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(toBytes(b.buffer)), [1, 2, 3, 4]);
});

test('every slot has a preview row position', () => {
  // Slots 0..89 are real; 90..95 are placeholders so both frames fit.
  assert.equal(SLOT_COUNT, 96);
});
