#!/bin/bash
# Bonedoc.app: mở máy chủ Bonedoc của phòng khám trong cửa sổ riêng (Chrome / Edge / Brave chế độ app, không có thì trình duyệt mặc định).
#   Bonedoc --cai-dat    hỏi lại địa chỉ máy chủ
#   Bonedoc --in-lenh    chỉ in lệnh sẽ chạy, không mở gì (để kiểm tra)
# Địa chỉ lưu ở ~/Library/Application Support/Bonedoc/server-url. Địa chỉ điền sẵn lúc dựng: Contents/Resources/default-url.txt.
# Biến dùng khi kiểm: BONEDOC_APPS = các thư mục chứa ứng dụng, cách nhau bằng dấu hai chấm (mặc định /Applications:~/Applications).

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CONF="$HOME/Library/Application Support/Bonedoc"
URL_FILE="$CONF/server-url"
DEFAULT_URL=""
[ -f "$APP_DIR/Resources/default-url.txt" ] && DEFAULT_URL="$(head -n 1 "$APP_DIR/Resources/default-url.txt" | tr -d '\r')"

DRY=0; RESET=0
for a in "$@"; do
  case "$a" in
    --in-lenh) DRY=1 ;;
    --cai-dat) RESET=1 ;;
  esac
done

normalize() { printf '%s' "$1" | tr -d '[:space:]' | sed 's#/*$##'; }
valid() { printf '%s' "$1" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'; }

ask() {
  # $1 = giá trị điền sẵn. In ra địa chỉ người dùng nhập; thoát mã 1 khi bấm Hủy.
  /usr/bin/osascript <<EOF 2>/dev/null
text returned of (display dialog "Nhập địa chỉ máy chủ Bonedoc của phòng khám (ví dụ https://phongkham.vn):" default answer "$1" with title "Bonedoc" buttons {"Hủy", "Mở"} default button "Mở" cancel button "Hủy")
EOF
}

URL=""
[ "$RESET" = 0 ] && [ -f "$URL_FILE" ] && URL="$(normalize "$(head -n 1 "$URL_FILE")")"
if ! valid "$URL"; then
  URL=""
  if [ "$DRY" = 1 ]; then
    URL="$(normalize "$DEFAULT_URL")"
  else
    guess="$DEFAULT_URL"; tries=0
    while [ "$tries" -lt 3 ]; do
      tries=$((tries + 1))
      ans="$(ask "$guess")" || exit 0
      ans="$(normalize "$ans")"
      if valid "$ans"; then URL="$ans"; break; fi
      /usr/bin/osascript -e 'display alert "Địa chỉ chưa đúng" message "Địa chỉ phải dạng https://ten-mien.vn (không có đường dẫn phía sau)." as warning' >/dev/null 2>&1
      guess=""
    done
    [ -n "$URL" ] || exit 1
    mkdir -p "$CONF" && printf '%s\n' "$URL" > "$URL_FILE"
  fi
fi
if ! valid "$URL"; then echo "Chưa có địa chỉ máy chủ hợp lệ." >&2; exit 2; fi

# Tìm trình duyệt Chromium có chế độ app.
IFS=':' read -r -a DIRS <<< "${BONEDOC_APPS:-/Applications:$HOME/Applications}"
BROWSER=""
for name in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
  for d in "${DIRS[@]}"; do
    if [ -d "$d/$name.app" ]; then BROWSER="$name"; break 2; fi
  done
done

if [ -n "$BROWSER" ]; then
  CMD=(open -na "$BROWSER" --args "--app=$URL/quan-ly" "--user-data-dir=$CONF/Profile" --no-first-run --no-default-browser-check)
else
  CMD=(open "$URL/quan-ly")
fi

if [ "$DRY" = 1 ]; then printf '%s\n' "${CMD[*]}"; exit 0; fi
exec "${CMD[@]}"
