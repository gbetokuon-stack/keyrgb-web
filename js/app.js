import { hexToRgb, rgbToCss, applyBrightness } from './protocol.js';
import {
  GROUPS, LED_SLOTS, PREVIEW_ROWS, defaultGroupSettings, buildPalette, applyLedMap,
} from './keymap.js';
import {
  hidSupported, getKnownDevices, requestKeyboards, uniqueDevices, candidateLabel,
  describeDevice, detectKind, createController,
} from './device.js';
import {
  BUILTIN_EFFECTS, GifSource, sampleFrameToPalette,
  saveGif, listGifs, deleteGif,
} from './gif.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STORAGE_KEY = 'keyrgb.groups.v1';
const KEY_STORAGE_KEY = 'keyrgb.keys.v1';

const el = (id) => document.getElementById(id);
const state = {
  groups: loadSettings(),
  keyColors: loadKeyColors(),
  mode: 'group', // 'group' | 'key'
  painting: false,
  knownDevices: [],
  previewPalette: null,
  gif: { selection: null, playing: false, frame: 0, token: 0, startedAt: 0, source: null },
  gifRecords: [],
  gifUrls: [],
  device: null,
  controller: null,
  demo: false,
  featureLength: null,
};

const ui = {
  badge: el('connectionBadge'),
  connect: el('btnConnect'),
  refresh: el('btnRefresh'),
  deviceInfo: el('deviceInfo'),
  deviceSelect: el('deviceSelect'),
  diagnostics: el('diagnostics'),
  optAutoMode: el('optAutoMode'),
  optPersist: el('optPersist'),
  selModel: el('selModel'),
  groupList: el('groupList'),
  preview: el('keyboardPreview'),
  modeGroup: el('modeGroup'),
  modeKey: el('modeKey'),
  keyControls: el('keyControls'),
  keyColor: el('keyColor'),
  keyBrightness: el('keyBrightness'),
  keyBrightnessValue: el('keyBrightnessValue'),
  keyCount: el('keyCount'),
  apply: el('btnApply'),
  status: el('statusText'),
  log: el('log'),
  builtinList: el('builtinList'),
  myGifList: el('myGifList'),
  gifUpload: el('gifUpload'),
  gifNow: el('gifNow'),
  gifInfo: el('gifInfo'),
  gifFps: el('gifFps'),
  gifFpsValue: el('gifFpsValue'),
  gifBrightness: el('gifBrightness'),
  gifBrightnessValue: el('gifBrightnessValue'),
  gifPlay: el('gifPlay'),
  gifStop: el('gifStop'),
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultGroupSettings();
    const parsed = JSON.parse(raw);
    const defaults = defaultGroupSettings();
    for (const g of GROUPS) {
      const s = parsed[g.id];
      if (!s) continue;
      defaults[g.id] = {
        color: /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : defaults[g.id].color,
        brightness: Math.max(0, Math.min(100, Number(s.brightness ?? 80))),
        enabled: s.enabled !== false,
      };
    }
    return defaults;
  } catch (_) {
    return defaultGroupSettings();
  }
}

function saveSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.groups)); } catch (_) { /* ignore */ }
}

function sanitizeKeyColors(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0 || idx >= LED_SLOTS.length || !value) continue;
    out[String(idx)] = {
      color: /^#[0-9a-f]{6}$/i.test(value.color || '') ? value.color : '#ff2d95',
      brightness: Math.max(0, Math.min(100, Number(value.brightness ?? 100))),
      enabled: value.enabled !== false,
    };
  }
  return out;
}

function loadKeyColors() {
  try {
    return sanitizeKeyColors(JSON.parse(localStorage.getItem(KEY_STORAGE_KEY) || '{}'));
  } catch (_) {
    return {};
  }
}

function saveKeys() {
  try { localStorage.setItem(KEY_STORAGE_KEY, JSON.stringify(state.keyColors)); } catch (_) { /* ignore */ }
  updateKeyCount();
}

function updateKeyCount() {
  const n = Object.keys(state.keyColors).length;
  ui.keyCount.textContent = `${n} phím được tuỳ chỉnh`;
  ui.modeKey.textContent = n ? `Từng phím (${n})` : 'Từng phím';
}

function setStatus(text, kind = '') {
  ui.status.textContent = text;
  ui.status.className = 'status' + (kind ? ' ' + kind : '');
}

function log(message, kind = '') {
  const row = document.createElement('div');
  const t = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  row.innerHTML = `<span class="t">${t}</span><span class="${kind}"></span>`;
  row.lastElementChild.textContent = message;
  ui.log.appendChild(row);
  ui.log.scrollTop = ui.log.scrollHeight;
}

function setBadge(text, kind = 'off') {
  ui.badge.textContent = text;
  ui.badge.className = 'badge badge-' + kind;
}

/* ---------- group controls ---------- */

function renderGroups() {
  ui.groupList.replaceChildren();
  for (const group of GROUPS) {
    const s = state.groups[group.id];
    const row = document.createElement('div');
    row.className = 'group-row' + (s.enabled ? '' : ' off');

    const color = document.createElement('input');
    color.type = 'color';
    color.value = s.color;
    color.title = 'Màu cho nhóm ' + group.label;
    color.addEventListener('input', () => {
      s.color = color.value;
      saveSettings();
      renderPreview();
    });

    const label = document.createElement('div');
    label.className = 'group-label';
    label.textContent = group.label;
    const small = document.createElement('small');
    small.textContent = group.desc;
    label.appendChild(small);

    const brightness = document.createElement('div');
    brightness.className = 'brightness';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0'; slider.max = '100'; slider.value = String(s.brightness);
    slider.title = 'Độ sáng';
    const value = document.createElement('span');
    value.textContent = s.brightness + '%';
    slider.addEventListener('input', () => {
      s.brightness = Number(slider.value);
      value.textContent = s.brightness + '%';
      saveSettings();
      renderPreview();
    });
    brightness.append(slider, value);

    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = s.enabled;
    enabled.title = 'Bật / tắt nhóm';
    enabled.addEventListener('change', () => {
      s.enabled = enabled.checked;
      row.classList.toggle('off', !s.enabled);
      saveSettings();
      renderPreview();
    });

    row.append(color, label, brightness, enabled);
    ui.groupList.appendChild(row);
  }
}

/* ---------- keyboard preview ---------- */

const KEY_LABELS = {
  'CAPS LOCK': 'CAPS',
  SPACE: 'SPACE',
  CTRL_R: 'R-CTRL',
  SHIFT_R: 'R-SHIFT',
  left: '←',
  UP: '↑',
  DOWN: '↓',
  RIGHT: '→',
  KNOB: '◉',
  ISO1: 'ISO',
  ISO2: 'ISO',
};

function keyLabel(name) {
  if (/^NULL/.test(name)) return '';
  return KEY_LABELS[name] || name;
}

function renderPreview() {
  const palette = state.previewPalette
    || buildPalette(state.groups, hexToRgb, applyBrightness, state.keyColors);
  ui.preview.replaceChildren();
  for (const rowIndices of PREVIEW_ROWS) {
    const row = document.createElement('div');
    row.className = 'kb-row';
    for (const idx of rowIndices) {
      const key = document.createElement('div');
      if (idx === null) {
        key.className = 'kb-key gap';
      } else {
        const slot = LED_SLOTS[idx];
        const rgb = palette[idx] || [0, 0, 0];
        const isOff = rgb.every((v) => v === 0);
        const custom = !!state.keyColors[String(idx)];
        key.className = 'kb-key'
          + (slot.name === 'SPACE' ? ' wide' : '')
          + (isOff ? ' dim' : '')
          + (custom ? ' custom' : '');
        key.dataset.idx = String(idx);
        key.style.background = isOff ? '#222b38' : rgbToCss(rgb);
        key.textContent = keyLabel(slot.name);
        key.title = `LED ${idx} · ${slot.name} · ${custom ? 'tuỳ chỉnh riêng' : 'nhóm ' + slot.group}`;
      }
      row.appendChild(key);
    }
    ui.preview.appendChild(row);
  }
  updateKeyCount();
}

/** Lightweight repaint during GIF playback (no DOM rebuild). */
function updatePreviewColors(palette) {
  for (const key of ui.preview.querySelectorAll('.kb-key[data-idx]')) {
    const rgb = palette[Number(key.dataset.idx)] || [0, 0, 0];
    const off = rgb.every((v) => v === 0);
    key.style.background = off ? '#222b38' : rgbToCss(rgb);
    key.classList.toggle('dim', off);
  }
}

/* ---------- GIF library ---------- */

function selectedGifId() {
  const sel = state.gif.selection;
  return sel ? sel.id : null;
}

function renderBuiltinList() {
  ui.builtinList.replaceChildren();
  for (const effect of BUILTIN_EFFECTS) {
    const card = document.createElement('div');
    card.className = 'gif-card' + (selectedGifId() === effect.id ? ' selected' : '');
    const thumb = document.createElement('div');
    thumb.className = 'gif-thumb gif-swatches';
    for (const color of effect.colors) {
      const bar = document.createElement('i');
      bar.style.background = color;
      thumb.appendChild(bar);
    }
    const body = document.createElement('div');
    body.className = 'gif-card-body';
    const title = document.createElement('strong');
    title.textContent = effect.name;
    const btn = document.createElement('button');
    btn.className = 'btn btn-small';
    btn.textContent = 'Chọn';
    btn.addEventListener('click', () => selectGif({ id: effect.id, type: 'builtin', effect }));
    body.append(title, btn);
    card.append(thumb, body);
    ui.builtinList.appendChild(card);
  }
}

function renderMyGifs() {
  for (const url of state.gifUrls) URL.revokeObjectURL(url);
  state.gifUrls = [];
  ui.myGifList.replaceChildren();
  if (!state.gifRecords.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Chưa có GIF. Nhấn "+ Upload GIF" để thêm.';
    ui.myGifList.appendChild(empty);
    return;
  }
  for (const record of state.gifRecords) {
    const url = URL.createObjectURL(record.blob);
    state.gifUrls.push(url);
    const card = document.createElement('div');
    card.className = 'gif-card' + (selectedGifId() === record.id ? ' selected' : '');
    const thumb = document.createElement('div');
    thumb.className = 'gif-thumb';
    const img = document.createElement('img');
    img.src = url;
    img.alt = record.name;
    thumb.appendChild(img);
    const body = document.createElement('div');
    body.className = 'gif-card-body';
    const title = document.createElement('strong');
    title.textContent = record.name;
    const actions = document.createElement('div');
    actions.className = 'gif-card-actions';
    const pick = document.createElement('button');
    pick.className = 'btn btn-small';
    pick.textContent = 'Chọn';
    pick.addEventListener('click', () => selectGif({ id: record.id, type: 'gif', record }));
    const del = document.createElement('button');
    del.className = 'btn btn-small';
    del.textContent = 'Xoá';
    del.addEventListener('click', async () => {
      if (state.gif.selection?.id === record.id) stopGif();
      try {
        await deleteGif(record.id);
        log(`Đã xoá GIF ${record.name}.`);
        await loadGifRecords();
      } catch (e) {
        log('Không xoá được GIF: ' + e.message, 'err');
      }
    });
    actions.append(pick, del);
    body.append(title, actions);
    card.append(thumb, body);
    ui.myGifList.appendChild(card);
  }
}

async function loadGifRecords() {
  try {
    state.gifRecords = await listGifs();
  } catch (e) {
    state.gifRecords = [];
    log('Không đọc được thư viện GIF: ' + e.message, 'err');
  }
  renderMyGifs();
}

function selectGif(selection) {
  state.gif.selection = selection;
  ui.gifNow.textContent = selection.type === 'builtin' ? selection.effect.name : selection.record.name;
  ui.gifInfo.textContent = selection.type === 'builtin'
    ? 'Hiệu ứng mẫu tạo trực tiếp'
    : `${selection.record.blob.size} byte · GIF tải lên`;
  renderBuiltinList();
  renderMyGifs();
  updateGifButtons();
  setStatus('Đã chọn ' + ui.gifNow.textContent + '. Nhấn "Phát lên LED".');
}

function updateGifButtons() {
  ui.gifPlay.disabled = !state.controller || !state.gif.selection || state.gif.playing;
  ui.gifStop.disabled = !state.gif.playing;
}

function stopGif() {
  state.gif.playing = false;
  state.gif.token++;
  state.gif.source?.decoder?.close?.();
  state.gif.source = null;
  state.previewPalette = null;
  ui.gifStop.disabled = true;
  renderPreview();
  updateGifButtons();
  setStatus('Đã dừng GIF');
}

async function playGif() {
  const sel = state.gif.selection;
  if (!sel) return;
  if (!state.controller) { setStatus('Kết nối bàn phím trước khi phát GIF.', 'error'); return; }
  try {
    await state.controller.prepare({
      allowModeWrite: ui.optAutoMode.checked,
      onStatus: (s) => log(s),
    });
  } catch (e) {
    log('Bỏ qua chuẩn bị chế độ: ' + e.message);
    setStatus('Bỏ qua đổi chế độ: ' + e.message, 'error');
  }
  let source = null;
  if (sel.type === 'gif') {
    try {
      source = await GifSource.fromBlob(sel.record.blob);
    } catch (e) {
      log('Không giải mã được GIF: ' + e.message, 'err');
      setStatus(e.message, 'error');
      return;
    }
  }
  const token = ++state.gif.token;
  state.gif.playing = true;
  state.gif.frame = 0;
  state.gif.source = source;
  state.gif.startedAt = performance.now();
  updateGifButtons();
  setStatus(`Đang phát ${ui.gifNow.textContent}...`, 'ok');
  log(`Bắt đầu phát ${ui.gifNow.textContent} (${ui.gifFps.value} FPS)`, 'ok');
  if (state.controller.kind === 'dongle') {
    log('GIF qua 2.4G có thể giật; dùng cáp USB-C để mượt hơn.');
  }
  runGifLoop(token, sel, source);
}

async function runGifLoop(token, sel, source) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const brightness = () => Number(ui.gifBrightness.value);
  const fpsDelay = () => Math.max(50, 1000 / Number(ui.gifFps.value));

  while (state.gif.playing && token === state.gif.token) {
    let palette;
    try {
      if (sel.type === 'builtin') {
        const t = performance.now() - state.gif.startedAt;
        const k = brightness() / 100;
        palette = sel.effect.makePalette(t, state.gif.frame).map((rgb) => rgb.map((v) => Math.round(v * k)));
      } else {
        const image = await source.decode(state.gif.frame);
        palette = sampleFrameToPalette(image, canvas, ctx, brightness());
        image.close?.();
      }
    } catch (e) {
      log('GIF: lỗi giải mã khung hình — ' + e.message, 'err');
      stopGif();
      return;
    }
    if (!state.gif.playing || token !== state.gif.token) return;
    state.previewPalette = palette;
    updatePreviewColors(palette);
    try {
      await state.controller.applyFrame(palette);
    } catch (e) {
      log('GIF: lỗi gửi LED — ' + e.message, 'err');
      setStatus('Lỗi gửi LED: ' + e.message, 'error');
      stopGif();
      return;
    }
    let wait = fpsDelay();
    if (source && source.frameCount > 1) wait = Math.max(wait, source.delay(state.gif.frame));
    await sleep(wait);
    state.gif.frame++;
  }
}

async function onGifUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.type !== 'image/gif' && !file.name.toLowerCase().endsWith('.gif')) {
    log('Vui lòng chọn file .gif', 'err');
    event.target.value = '';
    return;
  }
  try {
    const record = {
      id: crypto.randomUUID?.() || `gif-${Date.now()}`,
      name: file.name,
      blob: file,
      createdAt: Date.now(),
    };
    await saveGif(record);
    log(`Đã thêm GIF ${file.name} vào thư viện.`, 'ok');
    await loadGifRecords();
    selectGif({ id: record.id, type: 'gif', record });
  } catch (e) {
    log('Không lưu được GIF: ' + e.message, 'err');
  }
  event.target.value = '';
}

/* ---------- device handling ---------- */

function renderDevicePicker() {
  const previous = ui.deviceSelect.value;
  ui.deviceSelect.replaceChildren();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = `— ${state.knownDevices.length} thiết bị, chọn để thử —`;
  ui.deviceSelect.appendChild(placeholder);
  state.knownDevices.forEach((device, i) => {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = candidateLabel(device);
    ui.deviceSelect.appendChild(option);
  });
  if (previous && Number(previous) < state.knownDevices.length) ui.deviceSelect.value = previous;
}

function renderDeviceInfo() {
  if (!state.device) {
    ui.deviceInfo.innerHTML = '<p class="muted">Chưa có thiết bị. Nhấn <strong>Kết nối bàn phím</strong> rồi chọn bàn phím trong hộp thoại của trình duyệt.</p>';
    ui.diagnostics.textContent = '(chưa có dữ liệu)';
    return;
  }
  const d = state.device;
  const kind = detectKind(d);
  const kindLabel = {
    wired: 'USB-C có dây', dongle: '2.4 GHz dongle',
    bluetooth: 'Bluetooth (không điều khiển LED)', unknown: 'Chưa xác định',
  }[kind];
  ui.deviceInfo.replaceChildren();
  const rows = [
    ['Thiết bị', d.productName || '(không rõ)'],
    ['VID:PID', `0x${d.vendorId.toString(16).padStart(4, '0')}:0x${d.productId.toString(16).padStart(4, '0')}`],
    ['Kết nối', kindLabel],
    ['Collection', [...new Set(d.collections.map((c) => '0x' + c.usagePage.toString(16).padStart(4, '0')))].join(', ')],
    ['Feature report', state.featureLength ? `${state.featureLength} byte payload (ID 0x06)` : '—'],
  ];
  for (const [k, v] of rows) {
    const line = document.createElement('div');
    line.className = 'kv';
    const a = document.createElement('span'); a.textContent = k;
    const b = document.createElement('span'); b.textContent = v;
    line.append(a, b);
    ui.deviceInfo.appendChild(line);
  }
  const info = describeDevice(d);
  info.profile = ui.selModel.value;
  ui.diagnostics.textContent = JSON.stringify(info, null, 2);
}

async function tryConnect(device) {
  try {
    const controller = await createController(device);
    state.device = device;
    state.controller = controller;
    state.featureLength = controller.featureLength || null;
    state.demo = false;
    setBadge('Đã kết nối', 'on');
    ui.apply.disabled = false;
    updateGifButtons();
    ui.connect.textContent = 'Ngắt kết nối';
    renderDeviceInfo();
    setStatus('Kết nối thành công', 'ok');
    log('Đã mở ' + candidateLabel(device), 'ok');
    if (state.featureLength && state.featureLength !== 519) {
      log(`Feature report dài ${state.featureLength} byte (không phải 519) — đã tự nhận diện.`, '');
    }
    if (controller.ledMap) {
      const res = applyLedMap(controller.ledMap);
      if (res.applied) {
        log(`Đã đọc bảng LED thật từ firmware (${res.known} phím) — nhãn và nhóm màu khớp bàn phím.`, 'ok');
        renderPreview();
      } else {
        log('Bảng LED đọc về không hợp lệ — dùng map mặc định.', 'err');
      }
    }
    return true;
  } catch (e) {
    const hint = /open/i.test(e.message)
      ? ' — trên Linux thường do quyền /dev/hidraw (xem mục udev trong README); '
        + 'trên Windows do phần mềm hãng/system đang giữ thiết bị'
      : '';
    log(`  ✗ ${candidateLabel(device)}: ${e.message}${hint}`, 'err');
    return false;
  }
}

/** Try every HID interface; the OS often holds the keyboard interface exclusively. */
async function connectCandidates(devices) {
  const candidates = uniqueDevices(devices);
  if (!candidates.length) {
    setStatus('Không tìm thấy thiết bị nào.', 'error');
    return false;
  }
  log(`Thử lần lượt ${candidates.length} interface...`);
  for (const device of candidates) {
    if (await tryConnect(device)) return true;
  }
  setBadge('Chưa kết nối', 'off');
  setStatus('Không mở được kênh RGB.', 'error');
  log('Thử: đóng phần mềm RGB của hãng → rút/cắm lại cáp → bật lại app. Nếu đang dùng Bluetooth, chuyển sang wired hoặc 2.4G.', 'err');
  return false;
}

function kindText(device) {
  return { wired: 'USB-C', dongle: '2.4G', bluetooth: 'Bluetooth', unknown: '?' }[detectKind(device)];
}

async function disconnect() {
  if (state.gif.playing) stopGif();
  if (state.controller) await state.controller.close();
  state.controller = null;
  state.device = null;
  state.featureLength = null;
  ui.apply.disabled = true;
  updateGifButtons();
  ui.connect.textContent = 'Kết nối bàn phím';
  setBadge('Chưa kết nối', 'off');
  renderDeviceInfo();
  setStatus('Đã ngắt kết nối');
}

async function onConnectClick() {
  if (state.controller) { await disconnect(); return; }
  if (!hidSupported()) { log('WebHID không khả dụng trong trình duyệt này.', 'err'); return; }
  try {
    setStatus('Chờ bạn chọn thiết bị trong hộp thoại...');
    const selected = await requestKeyboards();
    state.knownDevices = selected;
    renderDevicePicker();
    log(`Đã cấp quyền cho ${selected.length} thiết bị/interface.`);
    await connectCandidates(selected);
  } catch (e) {
    log('Lỗi khi yêu cầu thiết bị: ' + e.message, 'err');
    setStatus(e.message, 'error');
  }
}

async function onRefreshClick() {
  if (!hidSupported()) { log('WebHID không khả dụng.', 'err'); return; }
  try {
    const devices = await getKnownDevices();
    state.knownDevices = devices;
    renderDevicePicker();
    log(`Tìm thấy ${devices.length} thiết bị đã được cấp quyền.`);
    for (const d of devices) log(`  • ${candidateLabel(d)}`);
    if (!state.controller) await connectCandidates(devices);
  } catch (e) {
    log('Lỗi quét thiết bị: ' + e.message, 'err');
  }
}

/* ---------- apply ---------- */

async function onApplyClick() {
  if (!state.controller) { setStatus('Chưa có thiết bị. Nhấn "Xem trước" để thử giao diện.', 'error'); return; }
  const palette = buildPalette(state.groups, hexToRgb, applyBrightness, state.keyColors);
  const persist = ui.optPersist.checked;
  const allowModeWrite = ui.optAutoMode.checked;
  try {
    ui.apply.disabled = true;
    setStatus('Đang gửi LED...');
    if (state.controller.kind === 'dongle') {
      await state.controller.apply(palette, { onStatus: (s) => setStatus(s, 'ok') });
    } else {
      await state.controller.apply(palette, {
        persist, allowModeWrite,
        onStatus: (s) => { setStatus(s); log(s); },
      });
    }
    const nKeys = Object.keys(state.keyColors).length;
    log(`Đã áp dụng ${GROUPS.filter((g) => state.groups[g.id].enabled).length} nhóm${nKeys ? ` + ${nKeys} phím tuỳ chỉnh` : ''}.`, 'ok');
  } catch (e) {
    log('Lỗi khi gửi LED: ' + e.message, 'err');
    setStatus(e.message, 'error');
  } finally {
    ui.apply.disabled = false;
  }
}

/* ---------- profiles ---------- */

function onSaveProfile() {
  const data = { app: 'keyrgb', version: 2, groups: state.groups, keyColors: state.keyColors };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'keyrgb-profile.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  log('Đã lưu profile ra file.', 'ok');
}

async function onLoadProfile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incoming = parsed.groups || parsed;
    const defaults = defaultGroupSettings();
    for (const g of GROUPS) {
      const s = incoming[g.id];
      if (!s) continue;
      defaults[g.id] = {
        color: /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : defaults[g.id].color,
        brightness: Math.max(0, Math.min(100, Number(s.brightness ?? 80))),
        enabled: s.enabled !== false,
      };
    }
    state.groups = defaults;
    state.keyColors = sanitizeKeyColors(parsed.keyColors || {});
    saveSettings();
    saveKeys();
    renderGroups();
    renderPreview();
    log(`Đã tải profile (${Object.keys(state.keyColors).length} phím tuỳ chỉnh).`, 'ok');
    setStatus('Đã tải profile', 'ok');
  } catch (e) {
    log('Không đọc được profile: ' + e.message, 'err');
  } finally {
    event.target.value = '';
  }
}

function onReset() {
  state.groups = defaultGroupSettings();
  saveSettings();
  renderGroups();
  renderPreview();
  log('Đã đặt lại màu mặc định.');
}

function onDemo() {
  state.demo = !state.demo;
  if (state.demo) {
    setBadge('Xem trước', 'demo');
    setStatus('Chế độ xem trước — không gửi dữ liệu lên thiết bị.');
  } else if (state.controller) {
    setBadge('Đã kết nối', 'on');
    setStatus('Sẵn sàng');
  } else {
    setBadge('Chưa kết nối', 'off');
    setStatus('Sẵn sàng');
  }
}

/* ---------- per-key painting ---------- */

function setMode(mode) {
  state.mode = mode;
  ui.modeGroup.classList.toggle('active', mode === 'group');
  ui.modeKey.classList.toggle('active', mode === 'key');
  ui.keyControls.hidden = mode !== 'key';
  ui.preview.classList.toggle('painting', mode === 'key');
  setStatus(mode === 'key'
    ? 'Tô từng phím: click trái / kéo để tô, click phải để xoá.'
    : 'Chế độ theo nhóm.');
}

function paintKey(idx, erase = false) {
  if (idx === null || idx === undefined) return;
  const key = String(idx);
  const previous = state.keyColors[key];
  if (erase) {
    if (!previous) return;
    delete state.keyColors[key];
  } else {
    const next = {
      color: ui.keyColor.value,
      brightness: Number(ui.keyBrightness.value),
      enabled: true,
    };
    if (previous && previous.color === next.color && previous.brightness === next.brightness) return;
    state.keyColors[key] = next;
  }
  saveKeys();
  renderPreview();
}

function keyIndexFromEvent(event) {
  const target = event.target?.closest?.('.kb-key[data-idx]');
  return target ? Number(target.dataset.idx) : null;
}

/* ---------- init ---------- */

function init() {
  if (!hidSupported()) el('browserNotice').hidden = false;
  renderGroups();
  renderPreview();
  renderDeviceInfo();
  renderBuiltinList();
  loadGifRecords();
  log('KeyRGB sẵn sàng. WebHID ' + (hidSupported() ? 'khả dụng ✓' : 'KHÔNG khả dụng ✗'), hidSupported() ? 'ok' : 'err');
  if (hidSupported()) {
    getKnownDevices().then((devices) => {
      if (devices.length) log(`Có ${devices.length} thiết bị đã được cấp quyền từ trước. Nhấn "Quét lại" để dùng lại.`);
    }).catch(() => {});
  }

  ui.connect.addEventListener('click', onConnectClick);
  ui.refresh.addEventListener('click', onRefreshClick);
  el('btnConnectPicked').addEventListener('click', () => {
    const i = Number(ui.deviceSelect.value);
    if (!Number.isInteger(i) || i < 0 || i >= state.knownDevices.length) {
      setStatus('Chọn một thiết bị trong danh sách.', 'error');
      return;
    }
    connectCandidates([state.knownDevices[i]]);
  });
  ui.apply.addEventListener('click', onApplyClick);
  el('btnDemo').addEventListener('click', onDemo);
  el('btnReset').addEventListener('click', onReset);
  el('btnSaveProfile').addEventListener('click', onSaveProfile);
  el('btnLoadProfile').addEventListener('click', () => el('fileProfile').click());
  el('fileProfile').addEventListener('change', onLoadProfile);
  el('btnClearLog').addEventListener('click', () => ui.log.replaceChildren());
  ui.selModel.addEventListener('change', () => {
    renderDeviceInfo();
    log('Profile hiển thị: ' + ui.selModel.options[ui.selModel.selectedIndex].text +
        '. (Hai bàn phím dùng chung giao thức nên không đổi cách gửi LED.)');
  });

  ui.modeGroup.addEventListener('click', () => setMode('group'));
  ui.modeKey.addEventListener('click', () => setMode('key'));
  ui.keyColor.addEventListener('input', () => renderPreview());
  ui.keyBrightness.addEventListener('input', () => {
    ui.keyBrightnessValue.textContent = ui.keyBrightness.value + '%';
  });
  el('btnClearKeys').addEventListener('click', () => {
    state.keyColors = {};
    saveKeys();
    renderPreview();
    log('Đã xoá tất cả phím tô riêng.');
  });

  ui.preview.addEventListener('contextmenu', (event) => {
    if (state.mode !== 'key') return;
    const idx = keyIndexFromEvent(event);
    if (idx === null) return;
    event.preventDefault();
    paintKey(idx, true);
  });
  ui.preview.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'key' || event.button !== 0) return;
    const idx = keyIndexFromEvent(event);
    if (idx === null) return;
    state.painting = true;
    paintKey(idx);
    event.preventDefault();
  });
  ui.preview.addEventListener('pointerover', (event) => {
    if (state.mode !== 'key' || !state.painting) return;
    paintKey(keyIndexFromEvent(event));
  });
  window.addEventListener('pointerup', () => { state.painting = false; });

  ui.gifUpload.addEventListener('change', onGifUpload);
  ui.gifPlay.addEventListener('click', playGif);
  ui.gifStop.addEventListener('click', stopGif);
  ui.gifFps.addEventListener('input', () => { ui.gifFpsValue.textContent = ui.gifFps.value; });
  ui.gifBrightness.addEventListener('input', () => {
    ui.gifBrightnessValue.textContent = ui.gifBrightness.value + '%';
  });
}

init();
