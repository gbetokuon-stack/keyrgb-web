import test from 'node:test';
import assert from 'node:assert/strict';

import { WiredController, DongleController } from '../js/device.js';
import { defaultGroupSettings, buildPalette, LED_SLOTS } from '../js/keymap.js';
import { hexToRgb, applyBrightness, OUTPUT_ID } from '../js/protocol.js';

function validConfig() {
  const cfg = new Uint8Array(128);
  cfg[9] = 0x01; cfg[10] = 0x15; cfg[59] = 0x47;
  cfg[126] = 0x5a; cfg[127] = 0xa5;
  return cfg;
}

class FakeWiredDevice {
  constructor() {
    this.vendorId = 0x258a;
    this.productId = 0x010c;
    this.productName = 'Fake Wired';
    this.collections = [{
      interfaceNumber: 2, usagePage: 0xff00, usage: 1,
      items: [{ type: 'feature', reportId: 0x06, reportSize: 8, reportCount: 519 }],
    }];
    this.sent = [];
  }
  async open() {}
  async close() {}
  async sendFeatureReport(id, data) {
    this.sent.push({ id, data: Uint8Array.from(data) });
    this.lastCmd = data[0];
  }
  async receiveFeatureReport() {
    const reply = new Uint8Array(519);
    if (this.lastCmd === 0x83) {
      reply[0] = 0x83; // cmd, no leading report ID (legacy fake)
      // 128 LED entries: [special, modifier, 0, usage]
      for (let i = 0; i < 128; i++) {
        const o = 7 + i * 4;
        reply[o] = 0;
        reply[o + 1] = 0;
        reply[o + 2] = 0;
        reply[o + 3] = i < 90 ? 0x04 + (i % 26) : 0; // plausible key usages
      }
    } else {
      reply.set(validConfig(), 7);
    }
    return reply;
  }
}

class FakeDongleDevice {
  constructor() {
    this.vendorId = 0x3554;
    this.productId = 0xfa09;
    this.productName = 'Fake Dongle';
    this.collections = [{
      usagePage: 0xff02, usage: 1,
      outputReports: [{ reportId: 0x13, items: [] }],
    }];
    this.sent = [];
  }
  async open() {}
  async close() {}
  async sendReport(id, data) { this.sent.push({ id, data: Uint8Array.from(data) }); }
}

test('wired controller probes config and sends one stream frame', async () => {
  const dev = new FakeWiredDevice();
  const c = new WiredController(dev);
  const init = await c.init();
  assert.equal(init.ok, true);
  assert.equal(c.featureLength, 519);
  assert.equal(dev.sent.length, 2);
  assert.equal(dev.sent[0].data[0], 0x84); // read config first
  assert.equal(dev.sent[1].data[0], 0x83); // then the read-only LED table
  assert.equal(c.ledMap.length, 128);

  const settings = defaultGroupSettings();
  const palette = buildPalette(settings, hexToRgb, applyBrightness);
  const statuses = [];
  await c.apply(palette, { allowModeWrite: false, onStatus: (s) => statuses.push(s) });
  const last = dev.sent.at(-1);
  assert.equal(last.id, 0x06);
  assert.equal(last.data[0], 0x08); // streaming cmd
  assert.ok(statuses.some((s) => s.includes('per-key')));
  assert.equal(dev.sent.filter((s) => s.data[0] === 0x04).length, 0); // no config write
});

test('wired controller uses static cmd when persist is requested', async () => {
  const dev = new FakeWiredDevice();
  const c = new WiredController(dev);
  await c.init();
  const palette = new Array(LED_SLOTS.length).fill([10, 20, 30]);
  await c.apply(palette, { persist: true, allowModeWrite: false });
  assert.equal(dev.sent.at(-1).data[0], 0x06);
});

test('animation loop sends frames without re-reading config', async () => {
  const dev = new FakeWiredDevice();
  const c = new WiredController(dev);
  await c.init();
  await c.prepare({ allowModeWrite: false });
  const afterPrepare = dev.sent.length;
  for (let i = 0; i < 3; i++) await c.applyFrame(new Array(96).fill([1, 2, 3]));
  assert.equal(dev.sent.length - afterPrepare, 3);
  assert.ok(dev.sent.slice(afterPrepare).every((s) => s.data[0] === 0x08));
});

test('dongle controller sends checksummed 19-byte output reports', async () => {
  const dev = new FakeDongleDevice();
  const c = new DongleController(dev);
  const init = await c.init();
  assert.equal(init.hasOutput, true);

  const settings = defaultGroupSettings();
  const palette = buildPalette(settings, hexToRgb, applyBrightness);
  await c.apply(palette);
  assert.ok(dev.sent.length > 0);
  for (const { id, data } of dev.sent) {
    assert.equal(id, OUTPUT_ID);
    assert.equal(data.length, 19);
    let sum = OUTPUT_ID;
    for (const b of data.subarray(0, 18)) sum += b;
    assert.equal(data[18], sum & 0xff);
  }
});
