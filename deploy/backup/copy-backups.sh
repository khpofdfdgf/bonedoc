#!/bin/sh
# Chép các bản sao lưu ĐÃ MÃ HÓA (backup-*.enc) sang máy khác bằng rsync qua SSH. Không chép khóa CLINIC_BACKUP_KEY (lưu riêng ở nơi khác).
#   deploy/backup/copy-backups.sh /var/lib/bonedoc/data nguoidung@may-khac:/mnt/bonedoc-backup [so_ngay_giu=90]
# Chạy hằng ngày bằng cron hoặc systemd timer, dùng khóa SSH riêng chỉ có quyền ghi vào thư mục đích.
set -eu
DATA="${1:?thiếu thư mục dữ liệu}"; DEST="${2:?thiếu nơi đến}"; KEEP="${3:-90}"
find "$DATA" -name 'backup-*.enc' -type f | grep -q . || { echo "Chưa có bản sao lưu .enc nào" >&2; exit 1; }
find "$DATA" -name 'backup-*.enc' -type f -print0 | xargs -0 -I{} rsync -t --checksum {} "$DEST/"
case "$DEST" in
  *:*) : ;;   # máy xa: dọn bản cũ ở đó bằng cron của máy đích
  *) find "$DEST" -name 'backup-*.enc' -mtime +"$KEEP" -delete ;;
esac
echo "Đã chép sang $DEST"
