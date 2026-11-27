# KeyRGB — chỉnh LED theo nhóm phím (AULA F75 / LEOBOG Hi75)

App web dùng **WebHID** để gửi gói tin RGB trực tiếp tới bàn phím cơ AULA F75,
LEOBOG Hi75 / Hi75C Pro (và các bàn phím cùng firmware `258A:010C` / `3554:FA09`).
Không cần cài driver hay phần mềm của hãng, không cần Python package (chỉ dùng
`serve.py` có sẵn trong Python).

> ⚠️ Đây là phần mềm độc lập, không phải của AULA/LEOBOG. Ghi config xuống bàn phím
> là thao tác có rủi ro. Đọc kỹ mục **An toàn** trước khi bật tuỳ chọn ghi config.

## Chạy

```bash
# trong thư mục keyrgb-web
python serve.py
```

Mở **Chrome hoặc Edge** tại <http://localhost:8000> → nhấn **Kết nối bàn phím** →
chọn bàn phím trong hộp thoại của trình duyệt.

- WebHID chỉ có trong Chromium (Chrome / Edge). Firefox/Safari không dùng được.
- `localhost` được coi là secure context nên không cần HTTPS.
- Nếu bạn mở trực tiếp `index.html` bằng `file://` và trình duyệt chặn WebHID,
  hãy dùng `serve.py` như trên.

## Sử dụng

1. **Đóng hoàn toàn phần mềm RGB của hãng** (chúng chiếm quyền HID thiết bị).
2. Chọn chế độ trên bàn phím:
   - **Có dây USB-C**: công tắc sau bàn phím để ở vị trí wired. Dùng được cả xem trước,
     gửi LED trực tiếp lẫn lưu vào bàn phím.
   - **2.4 GHz**: cắm dongle, công tắc ở 2.4G. Chỉ gửi LED trực tiếp; **không ghi config**.
   - **Bluetooth**: app chỉ đọc được thông tin, không gửi được LED.
3. Ở cột **Nhóm phím**, chọn màu / độ sáng / bật-tắt cho từng nhóm:
   chữ cái, WASD, hàng số, F-row, mũi tên, modifier, editing, dấu câu, Space, Esc.
4. Bàn phím xem trước bên phải đổi màu ngay lập tức (kể cả khi chưa có thiết bị —
   nhấn **Xem trước**).
5. Nhấn **Áp dụng lên bàn phím**.

### Tô từng phím (custom LED)

- Trên ô **Xem trước**, chuyển sang nút **Từng phím**.
- Chọn màu + độ sáng của "cọ", rồi **click trái** vào một phím để tô; **giữ chuột kéo qua nhiều phím** để tô hàng loạt.
- **Click phải** vào phím để xoá tuỳ chỉnh — phím đó sẽ lấy lại màu của nhóm.
- Phím được tô riêng có viền trắng và chấm trắng ở góc trên-right.
- Tô riêng được lưu trong profile và áp dụng được cả khi cắm dây lẫn dùng dongle 2.4G
  (trên 2.4G app gom các phím cùng màu thành từng nhóm để giảm số gói gửi).
- Nhấn **Xoá tất cả phím đã tô** để xoá toàn bộ tuỳ chỉnh.

### Thư viện GIF (phát lên LED theo thời gian thực)

- **GIF mẫu**: 6 hiệu ứng tạo trực tiếp trong app (cầu vòng, sóng, lửa, matrix, lấp lánh, thở tím).
- **GIF của tôi**: nhấn **+ Upload GIF** để chọn file `.gif` từ máy. File được lưu trong
  **IndexedDB của trình duyệt** (không upload lên server), hiện trong lưới và có nút xoá.
- Chọn một GIF/hiệu ứng → chỉnh **FPS** (5–20) và **độ sáng** → nhấn **Phát lên LED**.
  Bàn phím xem trước cũng chạy theo từng khung hình.
- App giải mã GIF bằng `ImageDecoder` (WebCodecs, có trong Chrome/Edge), lấy màu theo
  **vị trí LED trên lưới 21×8** rồi gửi từng frame qua WebHID. Chuỗi phát chỉ gửi frame,
  **không đọc/ghi config trong vòng lặp**.
- Giới hạn tốc độ: có dây ≥ 46.5 ms/frame (≤21 FPS); 2.4G chậm hơn và có thể giật —
  dùng cáp USB-C nếu muốn mượt. Chọn FPS thấp hơn nếu bàn phím có dấu hiệu bỏ phím.
- **Dừng** để trở lại màu nhóm/từng phím như cũ.

### Tuỳ chọn

- **Tự chuyển chế độ per-key** (bật mặc định): trước khi gửi màu, app đọc config
  128 byte từ bàn phím, kiểm tra chữ ký `5A A5`, chỉ đổi 3 byte đã biết
  (`[9]=01`, `[10]=15`, `[59]=47`) rồi ghi lại và đọc lại để xác nhận. Nếu bạn không
  muốn ghi config, bỏ tick này — nhưng màu có thể không hiện nếu bàn phím đang ở
  chế độ effect firmware.
- **Lưu vào bàn phím (cmd 0x06)**: frame tĩnh, giữ lại sau khi khởi động lại.
  Tắt đi sẽ dùng kênh streaming `0x08` (không ghi nhớ, phù hợp thử nghiệm).
- **Kiểu bàn phím**: AULA F75 và LEOBOG Hi75 dùng **cùng giao thức và cùng VID/PID**,
  nên lựa chọn này chỉ đổi nhãn hiển thị, không đổi cách gửi LED.
- **Lưu / Tải profile**: xuất/nhập file JSON cấu hình các nhóm; cũng tự lưu trong
  `localStorage` của trình duyệt.

## Thiết bị được hỗ trợ

| Thiết bị | VID:PID | Kết nối | Gửi LED |
|---|---|---|---|
| AULA F75 | `258A:010C` | USB-C | ✅ feature report `0x06` |
| LEOBOG Hi75 / Hi75C Pro | `258A:010C` | USB-C | ✅ feature report `0x06` |
| Dongle 2.4G (cả hai) | `3554:FA09` | 2.4 GHz | ✅ output report `0x13`, interface 1 |
| Bluetooth | `3554:FA07` | BLE | ❌ chỉ đọc pin |

## Giao thức (tóm tắt)

**Có dây** — feature report ID `0x06`, 520 byte trên dây (519 byte payload trong WebHID):

```
[0x06][cmd][00 00 01 00][len_lo len_hi][payload...][padding]
```

| Cmd | Mục đích | Layout |
|---|---|---|
| `0x06` | Per-key tĩnh (lưu lại) | 384 byte: R[128] G[128] B[128] |
| `0x08` | Streaming trực tiếp | 378 byte: 126 slot RGB xen kẽ |
| `0x0a` | Một màu cho mọi phím | 512 byte RGB xen kẽ |
| `0x84` / `0x04` | Đọc / ghi config 128 byte (kết thúc `5A A5`) | read-modify-write |

**2.4G** — output report ID `0x13`, 20 byte, interface 1:

```
[0x13][0x88][tổng chunks][chunk index][16+chunkLen][14 byte payload][checksum]
payload = lặp [R, G, B, số lượng, ...chỉ số LED]
checksum = tổng byte 0..18 mod 256
```

Thứ tự LED là column-major theo ma trận phím (xem `js/keymap.js`).

## An toàn

- **Không gửi lệnh lạ / lệnh firmware.** Một số command byte là vùng firmware;
  ghi bừa có thể brick bàn phím.
- **Không ghi config qua 2.4G.** Đã có báo cáo bàn phím ngừng nhận phím, phải
  flash lại firmware. App không bao giờ ghi config trên dongle.
- Config chỉ được ghi sau khi **đọc được block hợp lệ (`5A A5`)** và **đọc lại xác nhận**.
- Nhịp gửi có dây ≥ 46.5 ms (~21 FPS); gửi nhanh hơn có thể làm bàn phím bỏ phím.
- Nếu bàn phím đang chạy effect do firmware render, màu gửi từ host có thể bị
  firmware vẽ đè sau ~1 giây. Hãy chuyển sang chế độ per-key bằng phần mềm hãng
  (hoặc bật tuỳ chọn tự chuyển ở chế độ có dây).

## Keymap (bảng LED) — đọc thẳng từ firmware

App **không đoán** thứ tự LED: khi kết nối qua cáp, nó gửi command `0x83`
(read-only) để lấy bảng 128 entry × 4 byte của chính firmware:

```
[special, modifier, 0, usage]   // usage = HID keyboard usage id
```

- `slot = column * 6 + row` (column-major) → toạ độ vật lý dùng cho preview và GIF.
- `special = 0x0d` → Fn, `0x07` → nút núm xoay; `modifier` là bitmask HID.
- Nếu bản đọc không hợp lệ (< 40 phím nhận ra), app giữ map mặc định đã kiểm chứng
  trên AULA F75 (xem `SLOT_NAMES` trong `js/keymap.js`).
- Bảng đọc được in trong Nhật ký khi kết nối: `Đã đọc bảng LED thật từ firmware (...)`.

Vì vậy Hi75/biến thể firmware khác cũng tự khớp nhãn và nhóm màu. Nếu vẫn lệch, hover
một phím trong preview để xem `LED <index> · <tên> · nhóm ...` rồi sửa `SLOT_NAMES`.

- **GIF đã upload được lưu trong IndexedDB** (của trình duyệt hoặc của app desktop). App desktop dùng port cố định `47831` để origin ổn định, nên GIF và cài đặt được giữ nguyên giữa các lần mở. Nếu bạn chạy bản cũ (port ngẫu nhiên), GIF cũ có thể bị mất — upload lại một lần.

Thư mục `dist/` chứa file cài đặt đã build sẵn:

- `KeyRGB Setup 1.0.0.exe` — trình cài đặt (NSIS), tạo shortcut Desktop/Start Menu.
- `KeyRGB 1.0.0.exe` — bản portable, chạy không cần cài.

Ứng dụng desktop chạy trong khay hệ thống (system tray): đóng cửa sổ không tắt app,
LED vẫn tiếp tục phát. Chuột phải icon khay → **Thoát hoàn toàn** để dừng.

Tự build lại (cần Node.js + npm + wine trên Linux/macOS):

```sh
npm install
npm run dist:win      # Windows x64
npm run dist:linux    # Linux AppImage/deb
npm start             # chạy thử không build
```

## Xử lý sự cố

- **`Failed to open the device.` trên Linux** (hay gặp nhất): Chrome không có quyền mở
  `/dev/hidraw*` (mặc định `root:root 600`). Chạy một lần:

  ```sh
  cd keyrgb-web && sh setup-linux.sh
  ```

  Script cài `/etc/udev/rules.d/70-keyrgb-webhid.rules` (dùng `TAG+="uaccess"`, phải đặt
  tên `70-` để `73-seat-late.rules` áp ACL), reload udev rồi cấp quyền cho user đang
  đăng nhập. Sau đó **rút/cắm lại cáp** và mở lại Chrome.
  Kiểm tra nhanh: `ls -l /dev/hidraw*` phải thấy `+` (ACL) và
  `getfacl -p /dev/hidraw5` có dòng `user:<tên-bạn>:rw-`.
- **`Failed to open the device.` trên Windows**: Windows đang giữ độc quyền interface
  bàn phím/mouse của cùng thiết bị, hoặc phần mềm RGB của hãng còn chạy. App đã tự
  **thử lần lượt từng interface** và ghi rõ từng cái thất bại trong ô Nhật ký — đóng
  phần mềm hãng, rút/cắm lại cáp rồi nhấn **Kết nối bàn phím** lại. Hộp thoại của
  Chrome lọc theo VID nên có thể hiện nhiều mục cho cùng bàn phím — chọn mục có tên bàn
  phím, app sẽ tự thử từng interface và bỏ qua interface bị OS giữ.
- **Không thấy bàn phím trong hộp thoại**: đóng phần mềm hãng, rút/cắm lại cáp,
  thử trình duyệt Chrome/Edge bản mới nhất.
- **"Config không có chữ ký 5A A5"**: đang mở nhầm interface, hoặc firmware khác.
  Nhấn **Quét lại** xem danh sách collection; báo cáo nội dung ô **Chẩn đoán**.
- **Màu không hiện dù gửi thành công**: bật **Tự chuyển chế độ per-key**, hoặc dùng
  phần mềm hãng chuyển sang chế độ Self-define/per-key rồi thử lại.
- **Bàn phím bỏ phím / lặp phím sau khi áp dụng**: đang gửi quá nhanh hoặc đang ghi
  config quá nhiều. Giảm tần suất áp dụng, tắt tuỳ chọn lưu vào bàn phím.

## Tham khảo

Protocol được reverse-engineer bởi cộng đồng; mình chỉ đọc tài liệu để viết app này:

- `SibteProf/keylux` — `docs/PROTOCOL.md` (AULA F75, rất chi tiết)
- `bakiakyol/aula-f75-hub` — `docs/protocol.md`
- `x0sman/better-hi75c-pro-driver` — `docs/PROTOCOL.md` (LEOBOG Hi75C Pro)
- `NollieL/SignalRgb_CN_Key` — `Leobog Hi75.js` (map LED)

MIT. Dùng có trách nhiệm.
