# Cài / nâng cấp / gỡ máy chủ Bonedoc trên Windows. Chạy bởi Bonedoc-Server-<ver>-Windows-Setup.exe (cần quyền quản trị).
#   Bố cục:  <ThuMuc>\app (mã), node (Node.js), data (dữ liệu), secrets (khóa + tệp môi trường), logs (nhật ký chạy cũ, xem ghi chú)
#   Cài lại = nâng cấp: chỉ thay app và node; giữ nguyên data, secrets. Gỡ không xóa data, secrets.
#   Đăng ký dịch vụ bằng deploy\windows\install-service.ps1 (dùng lại nguyên bản, tác vụ "Bonedoc" chạy bằng SYSTEM lúc khởi động máy).
# Tham số:
#   -ThuMuc <thư mục>   mặc định C:\Bonedoc
#   -Cong <số>          cổng nghe trên 127.0.0.1, mặc định 3000 (chỉ dùng khi tạo tệp môi trường lần đầu)
#   -GoCai              gỡ dịch vụ và mã (giữ data, secrets)
#   -KhongDichVu        chế độ thử: không cần quyền quản trị, không khóa quyền, không đăng ký dịch vụ, không đổi múi giờ, không mở trình duyệt
#   -PayloadZip <tệp>   gói app + node (mặc định payload.zip cạnh kịch bản này)
param(
  [string]$ThuMuc = '',
  [int]$Cong = 3000,
  [string]$PayloadZip = '',
  [switch]$GoCai,
  [switch]$KhongDichVu
)
$ErrorActionPreference = 'Stop'
if (-not $ThuMuc) { $ThuMuc = $env:BONEDOC_CAI_THU_MUC }
if (-not $ThuMuc) { $ThuMuc = 'C:\Bonedoc' }
if ($env:BONEDOC_KHONG_DICH_VU -eq '1') { $KhongDichVu = $true }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $PayloadZip) { $PayloadZip = Join-Path $here 'payload.zip' }
$ThuMuc = [IO.Path]::GetFullPath($ThuMuc).TrimEnd('\')
$regKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BonedocServer'
$taskName = 'Bonedoc'
$SID_SYSTEM = '*S-1-5-18'; $SID_ADMINS = '*S-1-5-32-544'; $SID_USERS = '*S-1-5-32-545'

function Show-Msg([string]$text, [bool]$loi = $false) {
  if ($KhongDichVu) { Write-Host $text; return }
  Add-Type -AssemblyName System.Windows.Forms
  $icon = if ($loi) { [Windows.Forms.MessageBoxIcon]::Error } else { [Windows.Forms.MessageBoxIcon]::Information }
  [void][Windows.Forms.MessageBox]::Show($text, 'Bonedoc máy chủ', [Windows.Forms.MessageBoxButtons]::OK, $icon)
}
# Khóa quyền bằng SID như deploy\windows\install-service.ps1 (Windows tiếng Việt đổi tên nhóm).
function Lock-Dir([string]$Path, [switch]$ReadForUsers) {
  New-Item -ItemType Directory -Force -Path $Path | Out-Null
  if ($KhongDichVu) { return }
  $grants = @("${SID_SYSTEM}:(OI)(CI)F", "${SID_ADMINS}:(OI)(CI)F")
  if ($ReadForUsers) { $grants += "${SID_USERS}:(OI)(CI)RX" }
  & icacls.exe $Path /inheritance:r | Out-Null
  & icacls.exe $Path /grant:r @grants | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Không khóa được quyền thư mục $Path (icacls mã $LASTEXITCODE)" }
  & icacls.exe $Path /remove:g '*S-1-5-11' | Out-Null
  if (-not $ReadForUsers) { & icacls.exe $Path /remove:g $SID_USERS | Out-Null }
}
function New-Hex32 {
  $b = New-Object byte[] 32
  $r = [Security.Cryptography.RandomNumberGenerator]::Create(); $r.GetBytes($b); $r.Dispose()
  return (-join ($b | ForEach-Object { $_.ToString('x2') }))
}
function Write-Text([string]$Path, [string]$Text) { [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding $false)) }
function Stop-Bonedoc {
  if ($KhongDichVu) { return }
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  # Tiến trình node của chính bản cài này (tìm theo đường dẫn node.exe), không đụng Node khác trên máy.
  $nodeExe = (Join-Path $ThuMuc 'node\node.exe')
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq $nodeExe } catch { $false } } | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
}
function Swap-Dir([string]$Name, [string]$NewDir) {
  $cur = Join-Path $ThuMuc $Name; $old = Join-Path $ThuMuc ('.cu-' + $Name)
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
  if (Test-Path -LiteralPath $cur) {
    # Nhật ký chạy nằm trong app\logs (install-service.ps1 đặt cố định ở <AppDir>\logs): giữ lại khi thay mã.
    if ($Name -eq 'app' -and (Test-Path -LiteralPath (Join-Path $cur 'logs'))) { Move-Item -LiteralPath (Join-Path $cur 'logs') -Destination (Join-Path $NewDir 'logs') }
    Move-Item -LiteralPath $cur -Destination $old
  }
  try { Move-Item -LiteralPath $NewDir -Destination $cur }
  catch { if (Test-Path -LiteralPath $old) { Move-Item -LiteralPath $old -Destination $cur }; throw }
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
}

try {
  if ($ThuMuc.Contains("'") -or $ThuMuc.Contains('"')) { throw 'Thư mục cài không được chứa dấu nháy.' }
  if ($Cong -lt 1 -or $Cong -gt 65535) { throw 'Cổng phải từ 1 đến 65535.' }
  if (-not $KhongDichVu) {
    $isAdmin = (New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
      # Tự xin quyền quản trị (hộp thoại UAC) rồi chạy lại chính kịch bản này.
      $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-ThuMuc', ('"' + $ThuMuc + '"'), '-Cong', $Cong, '-PayloadZip', ('"' + $PayloadZip + '"'))
      if ($GoCai) { $a += '-GoCai' }
      $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $a -Verb RunAs -Wait -PassThru
      exit $p.ExitCode
    }
  }
  $app = Join-Path $ThuMuc 'app'; $node = Join-Path $ThuMuc 'node'; $data = Join-Path $ThuMuc 'data'
  $sec = Join-Path $ThuMuc 'secrets'; $logs = Join-Path $app 'logs'
  $keyFile = Join-Path $sec 'clinic.key'; $bakFile = Join-Path $sec 'backup.key'; $envFile = Join-Path $sec 'bonedoc.env'
  $installSvc = Join-Path $app 'deploy\windows\install-service.ps1'

  if ($GoCai) {
    Stop-Bonedoc
    if (-not $KhongDichVu -and (Test-Path -LiteralPath $installSvc)) { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installSvc -AppDir $app -Remove }
    # Nhật ký chuyển ra <ThuMuc>\logs trước khi xóa app.
    if (Test-Path -LiteralPath (Join-Path $app 'logs')) { Move-Item -LiteralPath (Join-Path $app 'logs') -Destination (Join-Path $ThuMuc 'logs') -Force -ErrorAction SilentlyContinue }
    foreach ($d in 'app', 'node', '.cai-moi', '.cu-app', '.cu-node') { $p = Join-Path $ThuMuc $d; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force } }
    if (-not $KhongDichVu) { Remove-Item -Path $regKey -Recurse -Force -ErrorAction SilentlyContinue }
    Show-Msg ("Đã gỡ máy chủ Bonedoc (dịch vụ và mã).`n`nDữ liệu và khóa VẪN CÒN, không bị xóa:`n  Dữ liệu: $data`n  Khóa và cấu hình: $sec`n`nChỉ xóa hai thư mục này khi chắc chắn không cần dữ liệu nữa. Mất khóa là mất dữ liệu đã mã hóa.")
    return
  }

  if (-not (Test-Path -LiteralPath $PayloadZip)) { throw "Không thấy gói cài: $PayloadZip" }
  $laLanDau = -not (Test-Path -LiteralPath $envFile)

  # 1) Thư mục + quyền (khóa trước khi ghi khóa bí mật vào).
  Lock-Dir $ThuMuc -ReadForUsers
  Lock-Dir $sec
  Lock-Dir $data
  Stop-Bonedoc

  # 2) Giải nén gói mới ra thư mục tạm cùng ổ rồi thay app, node (giữ data, secrets, logs).
  $moi = Join-Path $ThuMuc '.cai-moi'
  if (Test-Path -LiteralPath $moi) { Remove-Item -LiteralPath $moi -Recurse -Force }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($PayloadZip, $moi)
  foreach ($need in 'app\server.js', 'node\node.exe') { if (-not (Test-Path -LiteralPath (Join-Path $moi $need))) { throw "Gói cài thiếu $need" } }
  Swap-Dir 'node' (Join-Path $moi 'node')
  Swap-Dir 'app' (Join-Path $moi 'app')
  Remove-Item -LiteralPath $moi -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force -Path $logs | Out-Null
  $ver = ''
  $vf = Join-Path $app 'VERSION.txt'
  if (Test-Path -LiteralPath $vf) { $ver = (Get-Content -LiteralPath $vf -TotalCount 1).Trim() }

  # 3) Khóa dữ liệu và khóa sao lưu: tạo MỘT LẦN trên máy này. Đã có thì giữ nguyên.
  if (-not (Test-Path -LiteralPath $keyFile)) {
    if (@(Get-ChildItem -LiteralPath $data -Force -ErrorAction SilentlyContinue).Count -gt 0) {
      throw "Thư mục dữ liệu $data đã có dữ liệu nhưng thiếu khóa $keyFile. Dừng để khỏi tạo khóa mới làm mất dữ liệu: chép lại tệp khóa cũ vào đúng chỗ rồi chạy lại."
    }
    Write-Text $keyFile (New-Hex32)
  }
  if (-not (Test-Path -LiteralPath $bakFile)) { Write-Text $bakFile (New-Hex32) }
  if ($laLanDau) {
    $bak = (Get-Content -LiteralPath $bakFile -Raw).Trim()
    $lines = @(
      '# Tệp môi trường của máy chủ Bonedoc (do bộ cài tạo lần đầu, các lần nâng cấp KHÔNG ghi đè). Giải thích từng dòng: deploy\.env.example trong thư mục app.',
      '# Chỉ SYSTEM và Administrators đọc được. KHÔNG gửi tệp này qua chat hay email.',
      'NODE_ENV=production',
      'HTTPS=1',
      'TRUST_PROXY=1',
      '# Chỉ nghe trong máy: đặt Caddy / IIS (HTTPS) ở trước, xem docs\VAN_HANH.md. Có địa chỉ công khai thì thêm dòng PUBLIC_URL=https://ten-mien-cua-ban',
      "PORT=$Cong",
      'HOST=127.0.0.1',
      "DATA_DIR=$data",
      '# Múi giờ Việt Nam (docs\VAN_HANH.md mục 7)',
      'TZ=Asia/Ho_Chi_Minh',
      "CLINIC_KEY_FILE=$keyFile",
      "CLINIC_BACKUP_KEY=$bak"
    )
    Write-Text $envFile (($lines -join "`r`n") + "`r`n")
    # Múi giờ hệ thống: chỉ đặt ở lần cài đầu (đổi giữa chừng làm lệch các mốc giờ đã lưu).
    if (-not $KhongDichVu) {
      $tz = (& tzutil.exe /g)
      if ($tz -ne 'SE Asia Standard Time') { & tzutil.exe /s 'SE Asia Standard Time' }
    }
  }
  Copy-Item -LiteralPath $PSCommandPath -Destination (Join-Path $ThuMuc 'cai-may-chu.ps1') -Force -ErrorAction SilentlyContinue
  if (-not $KhongDichVu) {
    & icacls.exe $envFile /inheritance:r /grant:r "${SID_SYSTEM}:R" "${SID_ADMINS}:R" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Không khóa được quyền tệp môi trường.' }
  }

  if ($KhongDichVu) {
    Write-Host "Chế độ thử: đã giải nén vào $ThuMuc (không đăng ký dịch vụ). Phiên bản $ver. Lần đầu: $laLanDau"
    return
  }

  # 4) Đăng ký dịch vụ bằng install-service.ps1 có sẵn. Nó tìm node bằng Get-Command: đặt node của bản cài này lên đầu PATH.
  $env:Path = $node + ';' + $env:Path
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installSvc -AppDir $app -EnvFile $envFile
  if ($LASTEXITCODE -ne 0) { throw "Đăng ký dịch vụ không thành công (mã $LASTEXITCODE)." }

  # 5) Mục gỡ cài đặt trong Settings > Apps.
  New-Item -Path $regKey -Force | Out-Null
  $uninst = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $ThuMuc 'cai-may-chu.ps1') + '" -GoCai -ThuMuc "' + $ThuMuc + '"'
  $vals = @{ DisplayName = 'Bonedoc máy chủ'; DisplayVersion = $ver; Publisher = 'Bonedoc'; InstallLocation = $ThuMuc; UninstallString = $uninst }
  foreach ($k in $vals.Keys) { Set-ItemProperty -Path $regKey -Name $k -Value $vals[$k] }
  Set-ItemProperty -Path $regKey -Name NoModify -Value 1 -Type DWord
  Set-ItemProperty -Path $regKey -Name NoRepair -Value 1 -Type DWord

  # 6) Chờ máy chủ lên rồi mở trang quản trị nền tảng.
  $url = "http://127.0.0.1:$Cong/platform"
  $ok = $false
  for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
    try { $ok = ((Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) } catch { Start-Sleep -Seconds 2 }
  }
  $nhac = "QUAN TRỌNG: sao lưu thư mục khóa $sec (tệp clinic.key, backup.key) ra nơi riêng, tách khỏi máy chủ. Mất khóa là mất dữ liệu đã mã hóa."
  if ($laLanDau) {
    $nhac += "`n`nMật khẩu quản trị lần đầu nằm trong tệp $data\sysadmin-initial-password.txt (chỉ quản trị đọc được). Đăng nhập, đổi mật khẩu, rồi xóa tệp này.`nMáy chủ chỉ nghe 127.0.0.1:${Cong}: đặt HTTPS (Caddy hoặc IIS) ở trước, xem docs\VAN_HANH.md."
  }
  if ($ok) {
    Show-Msg ("Đã cài máy chủ Bonedoc $ver vào $ThuMuc và đang chạy.`n`n$nhac")
    Start-Process $url
  } else {
    Show-Msg ("Đã cài máy chủ Bonedoc $ver nhưng chưa thấy $url trả lời sau 80 giây. Xem nhật ký: $logs\bonedoc.log.`n`n$nhac") $true
    exit 3
  }
} catch {
  Show-Msg ('Cài không thành công: ' + $_.Exception.Message) $true
  exit 1
}
