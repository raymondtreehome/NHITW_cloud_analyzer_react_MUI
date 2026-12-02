# NHITW 報告：新電腦一鍵安裝（由 setup.bat 呼叫）
#
# 做的事：
#   1. 詢問共用資料夾（Enter 用預設 Z:\NHITW-Reports）
#   2. 顯示預覽，輸入 Y 才開始（或帶 --go 不詢問）
#   3. 把安裝包放到 C:\NHITW\NHITW（若不是從那裡執行）
#   4. 對共用資料夾跑寫入程式自我測試；失敗就停止
#   5. 安裝寫入程式（目前使用者，不需系統管理員）
#   6. 把擴充套件資料夾路徑放到剪貼簿，打開 Chrome 擴充功能頁，列出要手動點的 3 步
#
#   setup.ps1 [--output-path <共用資料夾>] [--target <資料夾>] [--go] [--no-browser]
#   setup.ps1 -h | --help
# 不連網；只寫安裝資料夾、%LOCALAPPDATA%\NHITW 與目前使用者登錄（經 install.ps1）。

$ErrorActionPreference = 'Stop'
$ExtensionId = 'jidlhmbpgkdbhnpganhohnehnfmhalkl'
$DefaultOutput = 'Z:\NHITW-Reports'  # 範例預設值，請改成院內的共用資料夾
$Usage = @"
用法：setup.ps1 [--output-path <共用資料夾>] [--target <資料夾>] [--go] [--no-browser]
      setup.ps1 -h | --help
  --output-path  報告共用資料夾（未指定時詢問，Enter 用 $DefaultOutput）
  --target       安裝資料夾（預設 C:\NHITW）
  --go           不詢問確認，直接安裝
  --no-browser   安裝後不自動開啟 Chrome
"@

if (($args.Count -eq 1) -and ($args[0] -cin @('-h', '--help'))) { Write-Output $Usage; exit 0 }

$Go = $false; $OutputPath = $null; $Target = 'C:\NHITW'; $NoBrowser = $false
$Seen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
$i = 0
while ($i -lt $args.Count) {
    $a = [string]$args[$i]
    if (-not $Seen.Add($a)) { [Console]::Error.WriteLine("重複的參數：$a"); Write-Output $Usage; exit 2 }
    switch -CaseSensitive -Exact ($a) {
        '--go' { $Go = $true }
        '--no-browser' { $NoBrowser = $true }
        { $_ -cin @('--output-path', '--target') } {
            $i++
            if ($i -ge $args.Count) { Write-Output $Usage; exit 2 }
            $value = [string]$args[$i]
            if ([string]::IsNullOrWhiteSpace($value) -or $value.TrimStart().StartsWith('-')) { Write-Output $Usage; exit 2 }
            if ($a -ceq '--output-path') { $OutputPath = $value } else { $Target = $value }
        }
        default { [Console]::Error.WriteLine("不認得的參數：$a"); Write-Output $Usage; exit 2 }
    }
    $i++
}

if ([Console]::IsInputRedirected -and (-not $OutputPath -or -not $Go)) {
    [Console]::Error.WriteLine('重新導向輸入時，請明確指定 --output-path 與 --go。')
    Write-Output $Usage
    exit 2
}

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$PkgRoot = Split-Path -Parent $MyInvocation.MyCommand.Path      # 這份安裝包的 NHITW 資料夾
foreach ($need in @('extension\manifest.json', 'writer\install.ps1', 'writer\Test-ReportWriter.ps1')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PkgRoot $need))) { Write-Output "✗ 安裝包不完整（缺 $need）。請先把 zip「全部解壓縮」再執行。"; exit 1 }
}

if (-not $OutputPath) {
    $ans = Read-Host "報告要存到哪個共用資料夾？直接按 Enter 使用 $DefaultOutput"
    $OutputPath = if ([string]::IsNullOrWhiteSpace($ans)) { $DefaultOutput } else { $ans.Trim().Trim('"') }
}
$OutputPath = $OutputPath.TrimEnd('\')
if ($OutputPath -match '^[A-Za-z]:$') { $OutputPath += '\' }

$Dest = Join-Path $Target 'NHITW'
$sameDir = ([IO.Path]::GetFullPath($PkgRoot).TrimEnd('\')) -ieq ([IO.Path]::GetFullPath($Dest).TrimEnd('\'))
$installed = Test-Path 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\tw.nhitw.report_writer'

Write-Output ''
Write-Output "安裝位置：$Dest$(if ($sameDir) { '（就是目前資料夾）' } else { '（會從目前資料夾複製過去）' })"
Write-Output "共用資料夾：$OutputPath$(if (Test-Path -LiteralPath $OutputPath -PathType Container) { '' } else { '　⚠ 目前找不到這個資料夾' })"
if ($installed) { Write-Output '注意：這台電腦已安裝過寫入程式，會以這次的設定覆蓋（之後更新請用 update.bat）。' }
$browserStep = if ($NoBrowser) { '手動開啟 Chrome 擴充功能頁' } else { '開啟 Chrome 擴充功能頁' }
Write-Output "步驟：測試共用資料夾 → 安裝寫入程式 → $browserStep"

if (-not $Go) {
    $ok = Read-Host '輸入 Y 開始安裝（其他鍵取消）'
    if ($ok -notmatch '^[Yy]$') { Write-Output '已取消，沒有做任何變更。'; exit 0 }
}

# 1. 放到安裝位置
if (-not $sameDir) {
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null
    $oldExt = Join-Path $Dest 'extension'
    if (Test-Path -LiteralPath $oldExt) { Remove-Item -LiteralPath $oldExt -Recurse -Force }
    Copy-Item -Path (Join-Path $PkgRoot '*') -Destination $Dest -Recurse -Force
    Write-Output "✓ 已放到 $Dest"
}
$writerDir = Join-Path $Dest 'writer'

# 2. 測試共用資料夾
Write-Output '測試共用資料夾中…'
$test = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $writerDir 'Test-ReportWriter.ps1') --output-dir $OutputPath 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
    Write-Output $test
    Write-Output "✗ 共用資料夾測試沒有通過，停止安裝。請確認 $OutputPath 存在且可寫入，或把上面的訊息拍照傳回。"
    exit 1
}
Write-Output '✓ 共用資料夾可正常寫入'

# 3. 安裝寫入程式
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $writerDir 'install.ps1') --extension-id $ExtensionId --output-path $OutputPath --go | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Output "✗ 寫入程式安裝失敗（代碼 $LASTEXITCODE）"; exit 1 }
Write-Output '✓ 寫入程式已安裝'

# 4. Chrome：剪貼簿放資料夾路徑，打開擴充功能頁
$extPath = Join-Path $Dest 'extension'
try { Set-Clipboard -Value $extPath } catch { }
if (-not $NoBrowser) {
    try { Start-Process 'chrome.exe' 'chrome://extensions' } catch { Write-Output '（無法自動開啟 Chrome，請自己打開 chrome://extensions）' }
} else {
    Write-Output '請手動開啟 chrome://extensions'
}

Write-Output ''
Write-Output '=== 最後在 Chrome 點 3 下 ==='
Write-Output '1. 擴充功能頁右上角打開「開發人員模式」'
Write-Output '2. 若有原版「更好的健保雲端 2.0」，把它的開關關掉'
Write-Output "3. 按「載入未封裝項目」→ 在資料夾視窗上方路徑列按 Ctrl+V 貼上 → Enter →「選擇資料夾」"
Write-Output "   （路徑已複製：$extPath）"
Write-Output '完成後把 Chrome 完全關閉再打開，進健保雲端即可。請在 popup 確認管制藥對照表的載入狀態，顯示未載入時再手動匯入。'
exit 0
