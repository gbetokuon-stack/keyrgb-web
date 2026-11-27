import {
  FEATURE_ID, OUTPUT_ID, FEATURE_LENGTHS, VID_SINOWEALTH, VID_COMPX,
  PID_RGB_WIRED, PID_DONGLE_24G, PID_BLUETOOTH,
  wiredReadConfigReport, wiredWriteConfigReport, wiredStaticFrame,
  wiredStreamFrame, wirelessFrames, findConfigBlock, isPerKeyMode,
  withPerKeyMode, wiredReadLedMapReport, parseLedMap, toBytes,
} from './protocol.js';
import { paletteToColorGroups } from './keymap.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function hidSupported() {
  return typeof navigator !== 'undefined' && !!navigator.hid;
}

export async function getKnownDevices() {
  if (!hidSupported()) return [];
  return await navigator.hid.getDevices();
}

/** Return every permitted candidate, not just the first interface of the device. */
export async function requestKeyboards() {
  if (!hidSupported()) throw new Error('Trình duyệt không hỗ trợ WebHID. Dùng Chrome hoặc Edge.');
  // Filter by vendor only, then probe each interface. Filtering by usage page
  // hides the real collection on some firmwares (usage page varies) and on
  // Windows the keyboard/mouse collections cannot be opened anyway.
  const selected = await navigator.hid.requestDevice({
    filters: [{ vendorId: VID_SINOWEALTH }, { vendorId: VID_COMPX }],
  });
  let known = [];
  try { known = await navigator.hid.getDevices(); } catch (_) { /* ignore */ }
  return uniqueDevices([...selected, ...known]);
}

export function uniqueDevices(devices) {
  const seen = new Set();
  const out = [];
  for (const d of devices) {
    // WebHID has no interfaceNumber; each OS HID node is identified by the
    // top-level collections it exposes. Without this the keyboard interface and
    // the vendor RGB interface collapse into one candidate.
    const usages = d.collections.map((c) => `${c.usagePage}:${c.usage}`).sort().join('|');
    const key = `${d.vendorId}:${d.productId}:${d.serialNumber || ''}:${usages}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

function usagePages(device) {
  return [...new Set(device.collections.map((c) => c.usagePage))]
    .map((p) => '0x' + p.toString(16).padStart(4, '0'));
}

/** Short label for logs when several interfaces share the same product name. */
export function candidateLabel(device) {
  const pages = usagePages(device).join(',') || '?';
  return `${device.productName || '?'} 0x${device.vendorId.toString(16).padStart(4, '0')}:0x${device.productId.toString(16).padStart(4, '0')} [${pages}] (${detectKind(device)})`;
}

function reportList(reports) {
  return (reports || []).map((r) => '0x' + Number(r.reportId || 0).toString(16).padStart(2, '0'));
}

export function describeDevice(device) {
  return {
    vendorId: device.vendorId,
    productId: device.productId,
    productName: device.productName || '(không rõ)',
    serialNumber: device.serialNumber || '',
    collections: device.collections.map((c) => ({
      usagePage: '0x' + c.usagePage.toString(16).padStart(4, '0'),
      usage: '0x' + c.usage.toString(16).padStart(4, '0'),
      featureReports: reportList(c.featureReports),
      outputReports: reportList(c.outputReports),
    })),
  };
}

export function detectKind(device) {
  if (device.vendorId === VID_COMPX && device.productId === PID_DONGLE_24G) return 'dongle';
  if (device.vendorId === VID_COMPX && device.productId === PID_BLUETOOTH) return 'bluetooth';
  if (device.vendorId === VID_SINOWEALTH && device.productId === PID_RGB_WIRED) return 'wired';
  return 'unknown';
}

function deriveFeatureLengths(device) {
  const lengths = new Set();
  for (const c of device.collections) {
    for (const report of c.featureReports || []) {
      if (Number(report.reportId || 0) !== FEATURE_ID) continue;
      let bytes = 0;
      for (const item of report.items || []) {
        const size = Number(item.reportSize || 8);
        const count = Number(item.reportCount || 0);
        bytes += Math.ceil((size * count) / 8);
      }
      if (bytes >= 100 && bytes <= 1024) lengths.add(bytes);
    }
  }
  return [...lengths];
}

/** USB-C wired transport (feature report 0x06, 520 bytes on the wire). */
export class WiredController {
  constructor(device) {
    this.device = device;
    this.featureLength = null;
    this.lastWrite = 0;
    this.kind = 'wired';
  }

  async init() {
    await this.device.open();
    const candidates = [...new Set([...deriveFeatureLengths(this.device), ...FEATURE_LENGTHS])];
    const errors = [];
    for (const len of candidates) {
      try {
        await this.device.sendFeatureReport(FEATURE_ID, wiredReadConfigReport(len));
        const reply = toBytes(await this.device.receiveFeatureReport(FEATURE_ID));
        const config = findConfigBlock(reply);
        if (config) {
          this.featureLength = len;
          this.config = config;
          // Read-only: ask the firmware for its real LED table so the preview
          // and per-key painting match this exact board/firmware.
          try {
            await this.device.sendFeatureReport(FEATURE_ID, wiredReadLedMapReport(len));
            const mapReply = toBytes(await this.device.receiveFeatureReport(FEATURE_ID));
            const entries = parseLedMap(mapReply);
            if (entries.length) this.ledMap = entries;
          } catch (e) {
            this.ledMap = null;
            errors.push('ledmap@' + len + ': ' + e.message);
          }
          return { ok: true, length: len, config, ledMap: this.ledMap || null };
        }
        errors.push(len + ': không thấy chữ ký 5A A5 trong phản hồi (sai interface?)');
      } catch (e) {
        errors.push(len + ': ' + e.message);
      }
    }
    throw new Error('Không mở được kênh RGB có dây. ' + errors.join(' | '));
  }

  async readConfig() {
    await this.device.sendFeatureReport(FEATURE_ID, wiredReadConfigReport(this.featureLength));
    const reply = toBytes(await this.device.receiveFeatureReport(FEATURE_ID));
    return findConfigBlock(reply);
  }

  async ensurePerKeyMode({ allowModeWrite, onStatus }) {
    const config = await this.readConfig();
    if (!config) throw new Error('Không đọc được config hợp lệ (5A A5). Không ghi cấu hình.');
    if (isPerKeyMode(config)) {
      onStatus?.('Đang ở chế độ per-key ✓');
      return;
    }
    if (!allowModeWrite) {
      onStatus?.('Cảnh báo: bàn phím không ở chế độ per-key; màu có thể không hiện. Bật "Tự chuyển chế độ" để sửa.');
      return;
    }
    onStatus?.('Đang chuyển sang chế độ per-key (ghi lại config đã đọc)...');
    const modified = withPerKeyMode(config);
    await this.device.sendFeatureReport(FEATURE_ID, wiredWriteConfigReport(modified, this.featureLength));
    await sleep(400); // config write triggers an asynchronous firmware repaint
    const verify = await this.readConfig();
    if (!verify || !isPerKeyMode(verify)) {
      throw new Error('Ghi chế độ per-key không xác nhận được. Kiểm tra lại bằng part software.');
    }
    this.config = verify;
    onStatus?.('Đã chuyển sang chế độ per-key ✓');
  }

  /** Call once before an animation loop. Never write config inside the loop. */
  async prepare({ allowModeWrite = false, onStatus } = {}) {
    try {
      await this.ensurePerKeyMode({ allowModeWrite, onStatus });
    } catch (e) {
      onStatus?.('Bỏ qua đổi chế độ: ' + e.message);
    }
  }

  /** Send a single frame with pacing. No config reads — safe to call at ~20 FPS. */
  async applyFrame(palette, { persist = false, onStatus } = {}) {
    const since = Date.now() - this.lastWrite;
    if (since < 46.5) await sleep(46.5 - since); // >=21 FPS; faster starves key scanning
    const frame = persist
      ? wiredStaticFrame(palette, 128, this.featureLength)
      : wiredStreamFrame(palette, 126, this.featureLength);
    await this.device.sendFeatureReport(FEATURE_ID, frame);
    this.lastWrite = Date.now();
    onStatus?.(persist ? 'Đã gửi frame tĩnh (lưu vào bàn phím) ✓' : 'Đã gửi frame trực tiếp ✓');
  }

  async apply(palette, { persist = false, allowModeWrite = false, onStatus } = {}) {
    await this.prepare({ allowModeWrite, onStatus });
    await this.applyFrame(palette, { persist, onStatus });
  }

  async close() {
    try { await this.device.close(); } catch (_) { /* ignore */ }
  }
}

/** 2.4 GHz dongle transport (20-byte output report 0x13). */
export class DongleController {
  constructor(device) {
    this.device = device;
    this.chunkTick = 0;
    this.kind = 'dongle';
  }

  async init() {
    await this.device.open();
    const hasOutput = this.device.collections.some(
      (c) => (c.outputReports || []).some((r) => Number(r.reportId || 0) === OUTPUT_ID),
    );
    return { ok: true, hasOutput };
  }

  async prepare() { /* never write config over the radio */ }

  async applyFrame(palette, { onStatus } = {}) {
    const groups = paletteToColorGroups(palette);
    const frames = wirelessFrames(groups);
    if (!frames.length) {
      onStatus?.('Không có màu nào để gửi.');
      return 0;
    }
    for (const frame of frames) {
      const since = Date.now() - this.chunkTick;
      if (since < 13) await sleep(13 - since); // vendor's measured minimum gap
      await this.device.sendReport(OUTPUT_ID, frame);
      this.chunkTick = Date.now();
    }
    onStatus?.(`Đã gửi ${frames.length} gói LED qua 2.4G ✓`);
    return frames.length;
  }

  async apply(palette, { onStatus } = {}) {
    await this.prepare();
    return this.applyFrame(palette, { onStatus });
  }

  async close() {
    try { await this.device.close(); } catch (_) { /* ignore */ }
  }
}

export async function createController(device) {
  try {
    const kind = detectKind(device);
    if (kind === 'bluetooth') {
      throw new Error('Bluetooth chỉ đọc được pin, không gửi được LED. Chuyển sang dây USB-C hoặc 2.4G.');
    }
    if (kind === 'dongle') {
      const c = new DongleController(device);
      await c.init();
      return c;
    }
    const c = new WiredController(device);
    await c.init();
    return c;
  } catch (e) {
    try { await device.close(); } catch (_) { /* best effort */ }
    throw e;
  }
}
