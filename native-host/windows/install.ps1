# 安裝 NHITW 報告寫入程式（目前使用者，不需系統管理員權限）
#
# 預設只預覽將要做的事；加 --go 才執行。
#   powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 --extension-id <32字元ID> --output-path \\SERVER\SHARE\Reports
#   powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 --extension-id <ID> --output-path <UNC> --go
#   powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 --uninstall [--go]
#
# 執行內容：
#   1. 複製 nhitw-report-writer.ps1 / .bat 到 %LOCALAPPDATA%\NHITW\report-writer\
#   2. 寫入設定檔（REPORT_OUTPUT_PATH、allowedOrigins）
#   3. 寫入 Native Messaging host manifest
#   4. 登錄 HKCU\Software\Google\Chrome\NativeMessagingHosts\tw.nhitw.report_writer
# 環境變數：只讀 LOCALAPPDATA（決定安裝位置），不讀其他變數。

$ErrorActionPreference = 'Stop'
$HostName = 'tw.nhitw.report_writer'
$Usage = @"
用法：install.ps1 --extension-id <ID> --output-path <UNC路徑> [--go]
      install.ps1 --uninstall [--go]
      install.ps1 -h | --help
  --extension-id  Chrome 擴充套件 ID（32 個 a-p 字元）
  --output-path   報告輸出資料夾（例如 \\SERVER\SHARE\Reports）
  --uninstall     移除登錄與安裝檔（不動報告資料夾）
  --go            實際執行；沒有此參數只預覽
"@

$ExtId = $null; $OutPath = $null; $Go = $false; $Uninstall = $false
$i = 0
while ($i -lt $args.Count) {
    $a = [string]$args[$i]
    switch -Exact ($a) {
        '-h' { Write-Output $Usage; exit 0 }
        '--help' { Write-Output $Usage; exit 0 }
        '--go' { $Go = $true }
        '--uninstall' { $Uninstall = $true }
        '--extension-id' { $i++; if ($i -ge $args.Count) { Write-Output $Usage; exit 2 }; $ExtId = [string]$args[$i] }
        '--output-path' { $i++; if ($i -ge $args.Count) { Write-Output $Usage; exit 2 }; $OutPath = [string]$args[$i] }
        default { [Console]::Error.WriteLine("不認得的參數：$a"); Write-Output $Usage; exit 2 }
    }
    $i++
}
if ($Uninstall -and ($ExtId -or $OutPath)) { [Console]::Error.WriteLine('--uninstall 不可與其他設定參數並用'); exit 2 }
if (-not $Uninstall) {
    if (-not $ExtId -or $ExtId -notmatch '^[a-p]{32}$') { [Console]::Error.WriteLine('--extension-id 缺漏或格式錯誤'); Write-Output $Usage; exit 2 }
    if (-not $OutPath -or $OutPath -notmatch '^(\\\\[^\\]+\\[^\\]+|[A-Za-z]:\\)') { [Console]::Error.WriteLine('--output-path 缺漏或不是 UNC／磁碟路徑'); Write-Output $Usage; exit 2 }
}

$InstallDir = Join-Path $env:LOCALAPPDATA 'NHITW\report-writer'
$RegKey = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
$SrcDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifestPath = Join-Path $InstallDir "$HostName.json"

if ($Uninstall) {
    Write-Output "[預覽] 刪除登錄 $RegKey"
    Write-Output "[預覽] 刪除資料夾 $InstallDir"
    if (-not $Go) { Write-Output '未加 --go，未做任何變更。'; exit 0 }
    if (Test-Path -LiteralPath $RegKey) { Remove-Item -LiteralPath $RegKey -Force }
    if (Test-Path -LiteralPath $InstallDir) { Remove-Item -LiteralPath $InstallDir -Recurse -Force }
    Write-Output '已移除。'
    exit 0
}

$origin = "chrome-extension://$ExtId/"
$config = [ordered]@{ REPORT_OUTPUT_PATH = $OutPath; allowedOrigins = @($origin); maxHtmlBytes = 31457280 }
$manifest = [ordered]@{
    name = $HostName
    description = 'NHITW report writer'
    path = (Join-Path $InstallDir 'nhitw-report-writer.bat')
    type = 'stdio'
    allowed_origins = @($origin)
}

Write-Output "[預覽] 複製寫入程式到 $InstallDir"
Write-Output "[預覽] 設定檔 REPORT_OUTPUT_PATH = $OutPath"
Write-Output "[預覽] 允許的擴充套件 $origin"
Write-Output "[預覽] 登錄 $RegKey -> $ManifestPath"
$reachable = Test-Path -LiteralPath $OutPath -PathType Container
Write-Output ("[檢查] 輸出資料夾目前{0}" -f $(if ($reachable) { '可存取' } else { '無法存取（安裝後仍可設定，寫入時會回報錯誤）' }))
if (-not $Go) { Write-Output '未加 --go，未做任何變更。'; exit 0 }

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $SrcDir 'nhitw-report-writer.ps1') -Destination $InstallDir -Force
Copy-Item -LiteralPath (Join-Path $SrcDir 'nhitw-report-writer.bat') -Destination $InstallDir -Force
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $InstallDir 'nhitw-report-writer.config.json'), (ConvertTo-Json $config -Depth 4), $utf8)
[System.IO.File]::WriteAllText($ManifestPath, (ConvertTo-Json $manifest -Depth 4), $utf8)
New-Item -Path $RegKey -Force | Out-Null
Set-Item -LiteralPath $RegKey -Value $ManifestPath
Write-Output '安裝完成。請重新啟動 Chrome。'
exit 0
