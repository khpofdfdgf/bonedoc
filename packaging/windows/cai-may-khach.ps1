# Cài app khách Bonedoc cho người dùng hiện tại (không cần quyền quản trị). Chạy bởi Bonedoc-<ver>-Windows-Setup.exe.
#   cai-may-khach.ps1                   cài vào %LOCALAPPDATA%\Programs\Bonedoc
#   cai-may-khach.ps1 -GoCai            gỡ cài đặt (không xóa địa chỉ máy chủ đã lưu trong %APPDATA%\Bonedoc)
#   -ThuMuc <thu muc>                   cài vào thư mục khác (để kiểm thử)
#   -KhongDangKy                        chỉ chép tệp: không tạo lối tắt, không ghi registry, không mở app (để kiểm thử)
param(
  [string]$ThuMuc = '',
  [switch]$GoCai,
  [switch]$KhongDangKy
)
$ErrorActionPreference = 'Stop'
if (-not $ThuMuc) { $ThuMuc = $env:BONEDOC_CAI_THU_MUC }
if (-not $ThuMuc) { $ThuMuc = Join-Path $env:LOCALAPPDATA 'Programs\Bonedoc' }
if ($env:BONEDOC_KHONG_DANG_KY -eq '1') { $KhongDangKy = $true }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$regKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Bonedoc'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Bonedoc.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Bonedoc.lnk'
$tieuDe = 'Bonedoc'

function Show-Msg([string]$text, [bool]$loi = $false) {
  if ($KhongDangKy) { Write-Host $text; return }
  Add-Type -AssemblyName System.Windows.Forms
  $icon = if ($loi) { [Windows.Forms.MessageBoxIcon]::Error } else { [Windows.Forms.MessageBoxIcon]::Information }
  [void][Windows.Forms.MessageBox]::Show($text, $tieuDe, [Windows.Forms.MessageBoxButtons]::OK, $icon)
}

try {
  if ($GoCai) {
    foreach ($l in @($startMenu, $desktop)) { if (Test-Path -LiteralPath $l) { Remove-Item -LiteralPath $l -Force } }
    if (-not $KhongDangKy) { Remove-Item -Path $regKey -Recurse -Force -ErrorAction SilentlyContinue }
    # Tệp đang chạy (chính kịch bản này) không xóa được ngay: để cmd xóa sau vài giây.
    $cmd = 'ping -n 3 127.0.0.1 >nul & rmdir /s /q "' + $ThuMuc + '"'
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WindowStyle Hidden
    Show-Msg ('Đã gỡ Bonedoc. Địa chỉ máy chủ đã lưu vẫn còn ở: ' + (Join-Path $env:APPDATA 'Bonedoc') + ' (xóa thư mục này nếu muốn).')
    return
  }

  $exe = Join-Path $here 'Bonedoc.exe'
  if (-not (Test-Path -LiteralPath $exe)) { throw 'Bộ cài thiếu Bonedoc.exe.' }
  # Bonedoc.exe chỉ là bộ mở trình duyệt nên thoát ngay; nếu vẫn đang chạy thì ghi đè báo lỗi ở bước chép.
  New-Item -ItemType Directory -Force -Path $ThuMuc | Out-Null
  foreach ($f in 'Bonedoc.exe', 'bonedoc.ico', 'VERSION.txt', 'cai-may-khach.ps1') {
    $src = Join-Path $here $f
    if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $ThuMuc $f) -Force }
  }
  $ver = ''
  $vf = Join-Path $ThuMuc 'VERSION.txt'
  if (Test-Path -LiteralPath $vf) { $ver = (Get-Content -LiteralPath $vf -TotalCount 1).Trim() }
  $target = Join-Path $ThuMuc 'Bonedoc.exe'

  if (-not $KhongDangKy) {
    $sh = New-Object -ComObject WScript.Shell
    foreach ($l in @($startMenu, $desktop)) {
      $s = $sh.CreateShortcut($l)
      $s.TargetPath = $target; $s.WorkingDirectory = $ThuMuc; $s.IconLocation = $target + ',0'; $s.Description = 'Bonedoc'
      $s.Save()
    }
    New-Item -Path $regKey -Force | Out-Null
    $uninst = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $ThuMuc 'cai-may-khach.ps1') + '" -GoCai -ThuMuc "' + $ThuMuc + '"'
    $kb = [int]((Get-ChildItem -LiteralPath $ThuMuc -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
    $vals = @{ DisplayName = 'Bonedoc'; DisplayVersion = $ver; Publisher = 'Bonedoc'; InstallLocation = $ThuMuc; DisplayIcon = $target; UninstallString = $uninst; QuietUninstallString = $uninst }
    foreach ($k in $vals.Keys) { Set-ItemProperty -Path $regKey -Name $k -Value $vals[$k] }
    Set-ItemProperty -Path $regKey -Name NoModify -Value 1 -Type DWord
    Set-ItemProperty -Path $regKey -Name NoRepair -Value 1 -Type DWord
    Set-ItemProperty -Path $regKey -Name EstimatedSize -Value $kb -Type DWord
  }
  Show-Msg ('Đã cài Bonedoc ' + $ver + ' vào ' + $ThuMuc + '. Mở Bonedoc ở màn hình nền hoặc Start Menu.')
  if (-not $KhongDangKy) { Start-Process -FilePath $target }
} catch {
  Show-Msg ('Cài không thành công: ' + $_.Exception.Message) $true
  exit 1
}
