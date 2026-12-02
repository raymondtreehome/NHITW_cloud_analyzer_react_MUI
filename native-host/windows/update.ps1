# NHITW 報告：一鍵更新（由 update.bat 呼叫）
#
# 做的事：
#   1. 在「下載」資料夾找最新的安裝包 zip（nhitw-report-package-*.zip 或 *診間安裝包*.zip）
#   2. 檢查 zip 內容（擴充套件與寫入程式都在）
#   3. 解壓縮覆蓋安裝資料夾（預設為本腳本上兩層，即 C:\NHITW）；extension 資料夾先清空再放新版
#   4. 沿用原本的共用資料夾設定，重新安裝寫入程式（寫入程式有改版時自動跟上）
# 之後：Chrome 沒在執行就直接開 Chrome；正在執行則在 popup 按「套用更新」，再在擴充功能頁按 ↻。
#
# 預設只預覽；加 --go 才執行。
#   update.ps1 [--downloads <資料夾>] [--target <資料夾>] [--skip-writer] [--go]
#   update.ps1 -h | --help
# 不連網；只讀「下載」資料夾、只寫安裝資料夾與 %LOCALAPPDATA%\NHITW（經 install.ps1）。

$ErrorActionPreference = 'Stop'
$ExtensionId = 'jidlhmbpgkdbhnpganhohnehnfmhalkl'
$Usage = @"
用法：update.ps1 [--downloads <資料夾>] [--target <資料夾>] [--skip-writer] [--go]
      update.ps1 -h | --help
  --downloads    找安裝包的資料夾（預設：目前使用者的「下載」）
  --target       安裝資料夾（預設：本腳本上兩層，例如 C:\NHITW）
  --skip-writer  不重新安裝寫入程式
  --go           實際更新；沒有此參數只預覽
"@

$Go = $false; $SkipWriter = $false
$Downloads = Join-Path $env:USERPROFILE 'Downloads'
$Target = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$i = 0
while ($i -lt $args.Count) {
    $a = [string]$args[$i]
    switch -Exact ($a) {
        '-h' { Write-Output $Usage; exit 0 }
        '--help' { Write-Output $Usage; exit 0 }
        '--go' { $Go = $true }
        '--skip-writer' { $SkipWriter = $true }
        '--downloads' { $i++; if ($i -ge $args.Count) { Write-Output $Usage; exit 2 }; $Downloads = [string]$args[$i] }
        '--target' { $i++; if ($i -ge $args.Count) { Write-Output $Usage; exit 2 }; $Target = [string]$args[$i] }
        default { [Console]::Error.WriteLine("不認得的參數：$a"); Write-Output $Usage; exit 2 }
    }
    $i++
}

[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path -LiteralPath $Downloads -PathType Container)) { Write-Output "✗ 找不到下載資料夾：$Downloads"; exit 1 }
$zip = Get-ChildItem -LiteralPath $Downloads -Filter '*.zip' -File |
    Where-Object { $_.Name -match 'nhitw-report-package|診間安裝包' } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $zip) { Write-Output "✗ 下載資料夾裡沒有安裝包（nhitw-report-package-*.zip 或 *診間安裝包*.zip）。請先從下載頁下載。"; exit 1 }

# 檢查 zip 內容並讀版本資訊
$build = ''
$archive = [IO.Compression.ZipFile]::OpenRead($zip.FullName)
try {
    $names = @($archive.Entries | ForEach-Object { $_.FullName -replace '\\', '/' })
    foreach ($need in @('NHITW/extension/manifest.json', 'NHITW/writer/install.ps1', 'NHITW/writer/nhitw-report-writer.ps1')) {
        if ($names -notcontains $need) { Write-Output "✗ 安裝包內容不完整（缺 $need）：$($zip.Name)"; exit 1 }
    }
    $buildEntry = $archive.Entries | Where-Object { ($_.FullName -replace '\\', '/') -eq 'NHITW/BUILD.txt' } | Select-Object -First 1
    if ($buildEntry) {
        $sr = New-Object IO.StreamReader($buildEntry.Open(), [Text.Encoding]::UTF8)
        try { $build = $sr.ReadToEnd().Trim() } finally { $sr.Dispose() }
    }
} finally { $archive.Dispose() }

$configPath = Join-Path $env:LOCALAPPDATA 'NHITW\report-writer\nhitw-report-writer.config.json'
$outputPath = $null
if (Test-Path -LiteralPath $configPath) {
    try { $outputPath = [string](Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).REPORT_OUTPUT_PATH } catch { $outputPath = $null }
}

Write-Output "安裝包：$($zip.Name)（$($zip.LastWriteTime.ToString('yyyy-MM-dd HH:mm'))）"
if ($build) { Write-Output "版本：$build" }
Write-Output "安裝資料夾：$Target（擴充套件：$Target\NHITW\extension）"
if ($SkipWriter) { Write-Output '寫入程式：略過' }
elseif ($outputPath) { Write-Output "寫入程式：沿用共用資料夾 $outputPath 重新安裝" }
else { Write-Output '寫入程式：尚未安裝，這次只更新檔案（第一次安裝請照 INSTALL-zh-TW.txt）' }

if (-not $Go) {
    Write-Output ''
    Write-Output '（預覽，尚未變更）確認後按任意鍵更新；要取消請直接關閉視窗。'
    exit 0
}

New-Item -ItemType Directory -Force -Path $Target | Out-Null
$extDir = Join-Path $Target 'NHITW\extension'
if (Test-Path -LiteralPath $extDir) { Remove-Item -LiteralPath $extDir -Recurse -Force }
Expand-Archive -LiteralPath $zip.FullName -DestinationPath $Target -Force
if (-not (Test-Path -LiteralPath (Join-Path $extDir 'manifest.json'))) { Write-Output '✗ 解壓縮後找不到擴充套件，請重新下載安裝包'; exit 1 }
Write-Output '✓ 檔案已更新'

if (-not $SkipWriter -and $outputPath) {
    $installer = Join-Path $Target 'NHITW\writer\install.ps1'
    & powershell -NoProfile -ExecutionPolicy Bypass -File $installer --extension-id $ExtensionId --output-path $outputPath --go | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Output "✗ 寫入程式重新安裝失敗（代碼 $LASTEXITCODE）"; exit 1 }
    Write-Output '✓ 寫入程式已更新'
}

Write-Output ''
# Chrome 每次啟動都會從資料夾重新讀取未封裝的擴充套件：沒在執行就不需要「套用更新」
$chromeRunning = @(Get-Process -Name chrome -ErrorAction SilentlyContinue).Count -gt 0
if ($chromeRunning) {
    Write-Output '下一步（Chrome 正在執行）：點擴充套件圖示 →「套用更新」→ 在打開的擴充功能頁按卡片上的 ↻（健保雲端分頁會自動重新整理）。'
    Write-Output '　　　　或者把 Chrome 完全關閉（含右下角系統匣的 Chrome）再打開，也會是新版。'
} else {
    Write-Output '下一步：Chrome 目前沒有執行，直接打開 Chrome 就是新版，不需要其他步驟。'
}
exit 0
