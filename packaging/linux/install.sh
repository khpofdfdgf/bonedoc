#!/bin/sh
# Cài / nâng cấp máy chủ Bonedoc từ bản .tar.gz (máy không dùng .deb). Chạy bằng root:  sudo ./install.sh
# Cài lại = nâng cấp: chỉ thay mã ở /opt/bonedoc; giữ dữ liệu (/var/lib/bonedoc), khóa và cấu hình (/etc/bonedoc).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng root: sudo $0" >&2; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "Bản này chỉ chạy trên Linux x86_64 (amd64); máy này là $(uname -m)." >&2; exit 1; }
[ -x "$HERE/bonedoc/node/bin/node" ] || { echo "Thiếu $HERE/bonedoc/node/bin/node: giải nén lại bằng  tar -xzpf  (giữ quyền chạy)." >&2; exit 1; }

if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  systemctl stop bonedoc.service >/dev/null 2>&1 || true
fi

# Mã: thay cả thư mục (không chứa dữ liệu hay cấu hình của phòng khám)
rm -rf /opt/bonedoc.new
cp -a "$HERE/bonedoc" /opt/bonedoc.new
chown -R root:root /opt/bonedoc.new
rm -rf /opt/bonedoc
mv /opt/bonedoc.new /opt/bonedoc

# Dịch vụ
install -D -m 0644 "$HERE/bonedoc.service" /etc/systemd/system/bonedoc.service

# Cấu hình: giữ tệp đang dùng; nếu khác bản mới thì để bản mới cạnh bên để so sánh
install -d -m 0750 /etc/bonedoc
if [ -e /etc/bonedoc/bonedoc.env ]; then
  if ! cmp -s "$HERE/bonedoc.env" /etc/bonedoc/bonedoc.env; then
    install -m 0600 "$HERE/bonedoc.env" /etc/bonedoc/bonedoc.env.new
    echo "Giữ nguyên /etc/bonedoc/bonedoc.env. Bản mẫu mới ở /etc/bonedoc/bonedoc.env.new (so sánh rồi xóa)."
  fi
else
  install -m 0600 "$HERE/bonedoc.env" /etc/bonedoc/bonedoc.env
fi

exec sh "$HERE/postinst" configure
