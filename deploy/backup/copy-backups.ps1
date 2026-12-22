# Chép các bản sao lưu ĐÃ MÃ HÓA (backup-*.enc) sang ổ hoặc máy khác. Không chép khóa: CLINIC_BACKUP_KEY phải được lưu riêng ở nơi khác.
#   powershell -File deploy\backup\copy-backups.ps1 -DataDir C:\bonedoc\data -Dest E:\bonedoc-backup [-KeepDays 90]
# Dest có thể là ổ USB, thư mục chia sẻ mạng (\\may-khac\bonedoc). Chạy hằng ngày bằng Task Scheduler.
param([Parameter(Mandatory)][string]$DataDir, [Parameter(Mandatory)][string]$Dest, [int]$KeepDays = 90)
$ErrorActionPreference = 'Stop'
$src = Get-ChildItem -Path $DataDir -Recurse -Filter 'backup-*.enc' -File -ErrorAction SilentlyContinue
if (-not $src) { Write-Warning 'Chưa thấy bản sao lưu .enc nào. Tạo bản sao lưu trong phần mềm (menu Sao lưu) trước.'; exit 1 }
New-Item -ItemType Directory -Force $Dest | Out-Null
$n = 0
foreach ($f in $src) {
  $to = Join-Path $Dest $f.Name
  if (-not (Test-Path $to) -or (Get-Item $to).Length -ne $f.Length) { Copy-Item $f.FullName $to -Force; $n++ }
  if ((Get-FileHash $f.FullName).Hash -ne (Get-FileHash $to).Hash) { throw "Bản chép lệch: $($f.Name)" }
}
Get-ChildItem $Dest -Filter 'backup-*.enc' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) | Remove-Item -Force
Write-Host "Đã chép $n bản mới sang $Dest (kiểm băm khớp)."
