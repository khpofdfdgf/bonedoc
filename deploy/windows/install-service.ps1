# Đăng ký Bonedoc chạy nền trên Windows bằng Task Scheduler có sẵn (không tải phần mềm lạ). Chạy bằng PowerShell "Run as administrator".
#   powershell -ExecutionPolicy Bypass -File deploy\windows\install-service.ps1 -AppDir C:\bonedoc -EnvFile C:\bonedoc-secrets\bonedoc.env
#   Gỡ: ... -Remove
# Tác vụ chạy lúc khởi động máy, tài khoản SYSTEM (lý do và rủi ro còn lại: docs\VAN_HANH.md), tự chạy lại khi lỗi. Script cũng khóa quyền ghi thư mục ứng dụng, dữ liệu, nhật ký (B-1). Đọc biến môi trường từ EnvFile (dòng KEY=giá trị; # là chú thích).
param(
  [string]$AppDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [string]$EnvFile = '',
  [string]$TaskName = 'Bonedoc',
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Cần chạy bằng quyền Administrator.' }
if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Đã gỡ tác vụ $TaskName."; return
}
$node = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path (Join-Path $AppDir 'server.js'))) { throw "Không thấy server.js trong $AppDir" }
if (-not $EnvFile -or -not (Test-Path $EnvFile)) { throw 'Cần -EnvFile trỏ tới tệp môi trường (xem deploy\.env.example). Để tệp ngoài thư mục dữ liệu và ngoài mã nguồn.' }

# B-1: tác vụ chạy bằng SYSTEM, nên ai sửa được mã nguồn hoặc trình chạy thì chạy được mã bằng SYSTEM ở lần khởi động sau.
# Khóa quyền ghi bằng SID (không dùng tên nhóm: Windows tiếng Việt đổi tên nhóm): SYSTEM *S-1-5-18, Administrators *S-1-5-32-544, Users *S-1-5-32-545.
#  - Thư mục ứng dụng và trình chạy: chỉ SYSTEM + Administrators ghi; Users chỉ đọc / chạy.
#  - Thư mục dữ liệu và thư mục nhật ký: chỉ SYSTEM + Administrators (Users không đọc, không ghi).
$SID_SYSTEM = '*S-1-5-18'; $SID_ADMINS = '*S-1-5-32-544'; $SID_USERS = '*S-1-5-32-545'
function Set-Acl-Locked([string]$Path, [switch]$ReadForUsers) {
  New-Item -ItemType Directory -Force -Path $Path | Out-Null
  $grants = @("${SID_SYSTEM}:(OI)(CI)F", "${SID_ADMINS}:(OI)(CI)F")
  if ($ReadForUsers) { $grants += "${SID_USERS}:(OI)(CI)RX" }
  & icacls.exe $Path /inheritance:r | Out-Null
  & icacls.exe $Path /grant:r @grants | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Không khóa được quyền thư mục $Path (icacls mã $LASTEXITCODE)" }
  & icacls.exe $Path /remove:g '*S-1-5-11' | Out-Null   # Authenticated Users (kế thừa từ ổ đĩa)
  if (-not $ReadForUsers) { & icacls.exe $Path /remove:g $SID_USERS | Out-Null }
}
# Thư mục dữ liệu: DATA_DIR trong EnvFile, mặc định <AppDir>\data
$dataDir = Join-Path $AppDir 'data'
Get-Content -LiteralPath $EnvFile -Encoding UTF8 | ForEach-Object { if ($_ -match '^\s*DATA_DIR=(.*)$') { $dataDir = ($matches[1] -replace '\s+#.*$','').Trim().Trim('"').Trim("'") } }
if (-not [IO.Path]::IsPathRooted($dataDir)) { $dataDir = Join-Path $AppDir $dataDir }
$logDir = Join-Path $AppDir 'logs'
Set-Acl-Locked $AppDir -ReadForUsers
Set-Acl-Locked $dataDir
Set-Acl-Locked $logDir
$oldLog = Join-Path $AppDir 'bonedoc.log'   # bản cài cũ ghi nhật ký ngay trong thư mục ứng dụng: chuyển vào thư mục đã khóa
if (Test-Path -LiteralPath $oldLog) { Move-Item -LiteralPath $oldLog -Destination (Join-Path $logDir 'bonedoc.old.log') -Force }

# Trình chạy nhỏ: nạp tệp môi trường rồi chạy máy chủ (khóa không nằm trong tham số tác vụ).
$runner = Join-Path $AppDir 'deploy\windows\run-bonedoc.ps1'
@"
`$ErrorActionPreference = 'Stop'
Get-Content -LiteralPath '$EnvFile' -Encoding UTF8 | ForEach-Object {
  if (`$_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { [Environment]::SetEnvironmentVariable(`$matches[1], (`$matches[2] -replace '\s+#.*$','').Trim(), 'Process') }
}
Set-Location -LiteralPath '$AppDir'
& '$node' --no-warnings server.js *>> (Join-Path '$logDir' 'bonedoc.log')
"@ | Set-Content -LiteralPath $runner -Encoding UTF8
& icacls.exe $runner /inheritance:r /grant:r "${SID_SYSTEM}:F" "${SID_ADMINS}:F" "${SID_USERS}:RX" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không khóa được quyền trình chạy $runner" }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runner`"" -WorkingDirectory $AppDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Đã đăng ký và chạy tác vụ $TaskName. Xem nhật ký: $logDir\bonedoc.log. Kiểm tra: Invoke-WebRequest http://127.0.0.1:3000/ -UseBasicParsing"
Write-Host 'Nhắc: dùng HTTPS qua Caddy hoặc IIS ở trước, đặt EnvFile chỉ tài khoản quản trị đọc được, lưu bản sao khóa chủ ở nơi riêng.'
