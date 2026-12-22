#!/bin/sh
# Gỡ máy chủ Bonedoc cài bằng install.sh. Chạy bằng root:  sudo ./uninstall.sh
# KHÔNG xóa dữ liệu, khóa, cấu hình, người dùng bonedoc.
set -e
[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng root: sudo $0" >&2; exit 1; }
if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  systemctl disable --now bonedoc.service >/dev/null 2>&1 || true
fi
rm -f /etc/systemd/system/bonedoc.service
rm -rf /opt/bonedoc
if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then systemctl daemon-reload || true; fi
cat <<'EOF'
Bonedoc đã được gỡ, nhưng dữ liệu và khóa được GIỮ LẠI để tránh mất nhầm:
  /var/lib/bonedoc        dữ liệu phòng khám
  /etc/bonedoc            khóa mã hóa (clinic.key, secrets.env) và cấu hình
Muốn xóa hẳn (KHÔNG khôi phục được), tự chạy:
  sudo rm -rf /var/lib/bonedoc /etc/bonedoc && sudo userdel bonedoc
EOF
