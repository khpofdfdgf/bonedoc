#!/bin/sh
# Chép các bản sao lưu ĐÃ MÃ HÓA (backup-*.enc) sang máy khác bằng rsync qua SSH. Không chép khóa CLINIC_BACKUP_KEY (lưu riêng ở nơi khác).
#   deploy/backup/copy-backups.sh /var/lib/bonedoc/data nguoidung@may-khac:/mnt/bonedoc-backup [so_ngay_giu=90]
# Chạy hằng ngày bằng cron hoặc systemd timer, dùng khóa SSH riêng chỉ có quyền ghi vào thư mục đích.
# B-20: giữ nguyên đường dẫn tương đối so với thư mục dữ liệu (tenants/<MÃ>/backups/...), để biết bản nào của phòng khám nào.
set -eu
DATA="${1:?thiếu thư mục dữ liệu}"; DEST="${2:?thiếu nơi đến}"; KEEP="${3:-90}"
find "$DATA" -name 'backup-*.enc' -type f | grep -q . || { echo "Chưa có bản sao lưu .enc nào" >&2; exit 1; }
case "$DEST" in
  *:*) : ;;
  *) mkdir -p "$DEST"; DEST=$(cd "$DEST" && pwd) ;;   # đường dẫn tuyệt đối, vì bước dưới đổi thư mục
esac
( cd "$DATA" && find . -name 'backup-*.enc' -type f -print0 | xargs -0 -I{} rsync -R -t --checksum {} "$DEST/" )
case "$DEST" in
  *:*) echo "Lưu ý: máy xa không tự dọn bản cũ. Trên máy đích, chạy hằng ngày: find <thư mục đích> -name 'backup-*.enc' -mtime +$KEEP -delete" >&2 ;;
  *) find "$DEST" -name 'backup-*.enc' -mtime +"$KEEP" -delete ;;
esac
echo "Đã chép sang $DEST"