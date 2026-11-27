#!/bin/sh
# Grant the logged-in desktop user access to the keyboard's raw HID interface so
# Chrome/Edge WebHID can open it. Run once:  sh setup-linux.sh
# (needs sudo; on most desktops it will ask for your password)
set -e

RULE=/etc/udev/rules.d/70-keyrgb-webhid.rules

if [ "$(id -u)" -ne 0 ]; then
  echo "Cần quyền root. Đang chạy lại bằng sudo..."
  exec sudo sh "$0" "$@"
fi

cat > "$RULE" <<'EOF'
# KeyRGB WebHID — AULA F75 / LEOBOG Hi75
# Wired 258a:010c, 2.4G dongle 3554:fa09.
# Named 70-* so TAG+="uaccess" is applied by 73-seat-late.rules.
KERNEL=="hidraw*", ATTRS{idVendor}=="258a", ATTRS{idProduct}=="010c", MODE="0660", TAG+="uaccess"
KERNEL=="hidraw*", ATTRS{idVendor}=="3554", ATTRS{idProduct}=="fa09", MODE="0660", TAG+="uaccess"
EOF

udevadm control --reload-rules
udevadm trigger --subsystem-match=hidraw --action=change
sleep 1

echo "Đã cài $RULE"
echo "Quyền hiện tại:"
ls -l /dev/hidraw* 2>/dev/null || true
echo
echo "Nếu Chrome vẫn báo \"Failed to open the device\":"
echo "  1. Rút/cắm lại cáp bàn phím"
echo "  2. Đóng hoàn toàn Chrome rồi mở lại"
echo "  3. Mở http://localhost:8000 và nhấn Kết nối"
