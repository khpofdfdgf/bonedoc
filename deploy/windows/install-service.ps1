# Đăng ký Bonedoc chạy nền trên Windows bằng Task Scheduler có sẵn (không tải phần mềm lạ). Chạy bằng PowerShell "Run as administrator".
#   powershell -ExecutionPolicy Bypass -File deploy\windows\install-service.ps1 -AppDir C:\bonedoc -EnvFile C:\bonedoc-secrets\bonedoc.env
#   Gỡ: ... -Remove
# Tác vụ chạy lúc khởi động máy, tài khoản SYSTEM, tự chạy lại khi lỗi. Đọc biến môi trường từ EnvFile (dòng KEY=giá trị; # là chú thích).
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

# Trình chạy nhỏ: nạp tệp môi trường rồi chạy máy chủ (khóa không nằm trong tham số tác vụ).
$runner = Join-Path $AppDir 'deploy\windows\run-bonedoc.ps1'
@"
`$ErrorActionPreference = 'Stop'
Get-Content -LiteralPath '$EnvFile' -Encoding UTF8 | ForEach-Object {
  if (`$_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { [Environment]::SetEnvironmentVariable(`$matches[1], (`$matches[2] -replace '\s+#.*$','').Trim(), 'Process') }
}
Set-Location -LiteralPath '$AppDir'
& '$node' --no-warnings server.js *>> (Join-Path '$AppDir' 'bonedoc.log')
"@ | Set-Content -LiteralPath $runner -Encoding UTF8

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runner`"" -WorkingDirectory $AppDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Đã đăng ký và chạy tác vụ $TaskName. Xem nhật ký: $AppDir\bonedoc.log. Kiểm tra: Invoke-WebRequest http://127.0.0.1:3000/ -UseBasicParsing"
Write-Host 'Nhắc: dùng HTTPS qua Caddy hoặc IIS ở trước, đặt EnvFile chỉ tài khoản quản trị đọc được, lưu bản sao khóa chủ ở nơi riêng.'
