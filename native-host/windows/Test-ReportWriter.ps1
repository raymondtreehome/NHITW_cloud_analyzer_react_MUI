# 寫入程式自我測試（只用不含個資的假報告；不動登錄）
#   powershell -NoProfile -ExecutionPolicy Bypass -File Test-ReportWriter.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File Test-ReportWriter.ps1 --output-dir \\SERVER\SHARE\Reports
# 預設寫入本機暫存資料夾；指定 --output-dir 時，在該資料夾下建立暫時子資料夾 nhitw-selftest-xxxx，
# 測完整個刪除（不碰資料夾內其他檔案）。結束碼：0 全部通過；1 有失敗；2 參數錯誤

$ErrorActionPreference = 'Stop'
$Usage = '用法：Test-ReportWriter.ps1 [--output-dir <共用資料夾路徑>] | -h | --help'
$TargetDir = $null
$i = 0
while ($i -lt $args.Count) {
    $a = [string]$args[$i]
    if ($a -eq '-h' -or $a -eq '--help') { Write-Output $Usage; exit 0 }
    elseif ($a -eq '--output-dir') {
        $i++
        if ($i -ge $args.Count -or $TargetDir) { Write-Output $Usage; exit 2 }
        $TargetDir = [string]$args[$i]
    }
    else { [Console]::Error.WriteLine("不認得的參數：$a"); Write-Output $Usage; exit 2 }
    $i++
}
if ($TargetDir -and -not (Test-Path -LiteralPath $TargetDir -PathType Container)) { Write-Output "FAIL 找不到資料夾 $TargetDir"; exit 1 }

$SrcDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Join-Path ([System.IO.Path]::GetTempPath()) ('nhitw-rw-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$HostDir = Join-Path $Root 'host'
$LogDir = Join-Path $Root 'log'
if ($TargetDir) {
    $OutDir = Join-Path $TargetDir ('nhitw-selftest-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
} else {
    $OutDir = Join-Path $Root 'out'
}
New-Item -ItemType Directory -Path $HostDir, $OutDir, $LogDir -Force | Out-Null
Write-Output "輸出資料夾：$OutDir"
Copy-Item -LiteralPath (Join-Path $SrcDir 'nhitw-report-writer.ps1') -Destination $HostDir
$Origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Set-Config($outPath) {
    $cfg = @{ REPORT_OUTPUT_PATH = $outPath; allowedOrigins = @($Origin); logDir = $LogDir }
    [System.IO.File]::WriteAllText((Join-Path $HostDir 'nhitw-report-writer.config.json'), (ConvertTo-Json $cfg), $utf8)
}
Set-Config $OutDir
$PsExe = (Get-Process -Id $PID).Path

function ConvertTo-JsonLarge($obj) {
    if ($PSVersionTable.PSVersion.Major -ge 6) { return ConvertTo-Json $obj -Compress -Depth 5 }
    Add-Type -AssemblyName System.Web.Extensions
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    return $ser.Serialize($obj)
}

function Invoke-Host([string[]]$hostArgs, $message) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $PsExe
    $quoted = @($hostArgs | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $psi.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + (Join-Path $HostDir 'nhitw-report-writer.ps1') + '" ' + $quoted
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    # .NET Framework 會以 Console.InputEncoding 建立子程序 stdin；主控台為 65001（帶 BOM 的 UTF-8）時
    # 會先寫入 EF BB BF，使長度前綴錯位。啟動前暫時改成不帶 BOM 的 UTF-8。（Chrome 直接寫原始位元組，不受影響）
    $prevInputEncoding = [Console]::InputEncoding
    [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
    try { $p = [System.Diagnostics.Process]::Start($psi) } finally { [Console]::InputEncoding = $prevInputEncoding }
    $stdin = $p.StandardInput.BaseStream
    if ($null -ne $message) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-JsonLarge $message))
        $stdin.Write([BitConverter]::GetBytes([uint32]$bytes.Length), 0, 4)
        $stdin.Write($bytes, 0, $bytes.Length)
    }
    $stdin.Close()
    $ms = New-Object System.IO.MemoryStream
    $p.StandardOutput.BaseStream.CopyTo($ms)
    $p.WaitForExit()
    $raw = $ms.ToArray()
    $resp = $null
    if ($null -ne $message -and $raw.Length -ge 4) {
        $len = [BitConverter]::ToUInt32($raw, 0)
        $resp = [System.Text.Encoding]::UTF8.GetString($raw, 4, $len) | ConvertFrom-Json
    }
    return @{ exit = $p.ExitCode; resp = $resp; stdout = [System.Text.Encoding]::UTF8.GetString($raw) }
}

function New-FakeReport([string]$requestId, [string]$marker) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="nhitw-report-request-id" content="' + $requestId + '">' +
        '</head><body>' + $marker + '</body></html>'
}

# 任何未預期的例外也要清掉暫存資料夾
trap {
    Write-Output "FAIL 未預期的錯誤：$($_.Exception.GetType().Name) 第 $($_.InvocationInfo.ScriptLineNumber) 行"
    Remove-Item -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue
    if ($TargetDir) { Remove-Item -LiteralPath $OutDir -Recurse -Force -ErrorAction SilentlyContinue }
    exit 1
}
$failures = 0
function Check([string]$name, [bool]$cond) {
    if ($cond) { Write-Output "PASS $name" } else { Write-Output "FAIL $name"; $script:failures++ }
}

$Name = [string][char]0x6E2C + [char]0x8A66 + '_20260101-090000.html'  # 「測試_20260101-090000.html」

# 參數守衛
$r = Invoke-Host @('--help') $null; Check '--help exit 0' ($r.exit -eq 0)
$r = Invoke-Host @('--bogus') $null; Check '--bogus exit 2' ($r.exit -eq 2)
$r = Invoke-Host @() $null; Check 'no origin exit 2' ($r.exit -eq 2)
Check 'guards wrote nothing' ((Get-ChildItem -LiteralPath $OutDir -Force | Measure-Object).Count -eq 0)

# ping / check
$r = Invoke-Host @($Origin) @{ type = 'ping' }; Check 'ping ok' ($r.resp.ok -eq $true)
$r = Invoke-Host @($Origin) @{ type = 'check' }; Check 'check writable' ($r.resp.writable -eq $true)
$r = Invoke-Host @('chrome-extension://pppppppppppppppppppppppppppppppp/') @{ type = 'ping' }; Check 'other origin rejected' ($r.resp.error -eq 'origin_not_allowed')

# 新建
$r = Invoke-Host @($Origin) @{ type = 'write'; requestId = 'r1'; fileName = $Name; html = (New-FakeReport 'r1' 'v1') }
Check 'create' ($r.resp.status -eq 'created' -and $r.resp.fileName -eq $Name)
# 同檔名再寫 → 另存 -2，不覆蓋
$r = Invoke-Host @($Origin) @{ type = 'write'; requestId = 'r2'; fileName = $Name; html = (New-FakeReport 'r2' 'v2') }
Check 'same name gets suffix' ($r.resp.status -eq 'created' -and $r.resp.fileName -ne $Name -and $r.resp.fileName.EndsWith('-2.html'))
Check 'original untouched' ((Get-Content -LiteralPath (Join-Path $OutDir $Name) -Raw -Encoding UTF8).Contains('v1'))
# 非法輸入
$r = Invoke-Host @($Origin) @{ type = 'write'; requestId = 'x1'; fileName = '..\evil.html'; html = (New-FakeReport 'x1' 'x') }
Check 'path traversal rejected' ($r.resp.error -eq 'bad_file_name')
$r = Invoke-Host @($Origin) @{ type = 'write'; requestId = 'x2'; fileName = 'a.html'; html = '<html>not a report</html>' }
Check 'non-report rejected' ($r.resp.error -eq 'not_a_report')
# 大檔（> 2MB，驗證 PowerShell 5.1 JSON 上限繞道）
$big = New-FakeReport 'big' ('x' * 3MB)
$r = Invoke-Host @($Origin) @{ type = 'write'; requestId = 'big'; fileName = 'big.html'; html = $big }
Check 'large (3MB) write' ($r.resp.status -eq 'created')
# 沒有暫存檔殘留
Check 'no temp left' ((Get-ChildItem -LiteralPath $OutDir -Force -Filter '.~*' | Measure-Object).Count -eq 0)
# 日誌不含姓名或內容
$log = Get-Content -LiteralPath (Join-Path $LogDir 'report-writer.log') -Raw -Encoding UTF8
Check 'log has no file name' (-not $log.Contains([string][char]0x6E2C) -and -not $log.Contains('v1'))
# 輸出資料夾不存在
Set-Config (Join-Path $Root 'missing')
$r = Invoke-Host @($Origin) @{ type = 'check' }; Check 'missing output path reported' ($r.resp.error -eq 'output_path_missing')

Remove-Item -LiteralPath $Root -Recurse -Force
if ($TargetDir) { Remove-Item -LiteralPath $OutDir -Recurse -Force }
if ($failures -gt 0) { Write-Output "$failures 項失敗"; exit 1 }
Write-Output '全部通過'
exit 0
