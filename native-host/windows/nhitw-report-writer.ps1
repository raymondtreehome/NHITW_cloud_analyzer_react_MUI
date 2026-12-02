# NHITW 報告寫入程式（Chrome Native Messaging host）
#
# 由 Chrome 啟動，經 stdin/stdout 交換「4 位元組長度 + UTF-8 JSON」訊息。
# 只做一件事：把擴充套件產生好的 HTML 安全地寫進設定檔指定的共用資料夾。
#   - 輸出路徑只由本機設定檔決定（REPORT_OUTPUT_PATH），擴充套件無法指定路徑。
#   - 先寫暫存檔，完成後以「不覆蓋」的移動放到正式檔名；同名時自動加 -2、-3。
#   - 永不覆蓋既有報告（檔名含擷取時間，舊查詢不可能蓋掉新報告）。
#   - 日誌只記 requestId、動作與狀態碼，不記姓名、檔名或內容。
#
# 相容 Windows PowerShell 5.1 與 PowerShell 7。
#
# 用法（僅供說明；正常由 Chrome 帶入 origin 參數啟動）：
#   nhitw-report-writer.ps1 chrome-extension://<擴充套件ID>/ [--parent-window=<n>]
#   nhitw-report-writer.ps1 -h | --help

$ErrorActionPreference = 'Stop'
$HostVersion = '1.0.0'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Usage = @"
NHITW 報告寫入程式 $HostVersion（Chrome Native Messaging host）
用法：nhitw-report-writer.ps1 chrome-extension://<擴充套件ID>/ [--parent-window=<n>]
      nhitw-report-writer.ps1 -h | --help
由 Chrome 啟動；設定檔：$ScriptDir\nhitw-report-writer.config.json
"@

# ---------- 參數守衛（在任何副作用之前） ----------
$Origin = $null
foreach ($a in $args) {
    if ($a -eq '-h' -or $a -eq '--help') { Write-Output $Usage; exit 0 }
    elseif ($a -match '^chrome-extension://[a-p]{32}/$') {
        if ($Origin) { [Console]::Error.WriteLine('重複的 origin 參數'); exit 2 }
        $Origin = $a
    }
    elseif ($a -match '^--parent-window=\d+$') { }
    else { [Console]::Error.WriteLine("不認得的參數：$a"); [Console]::Error.WriteLine($Usage); exit 2 }
}
if (-not $Origin) { [Console]::Error.WriteLine('缺少 chrome-extension origin 參數（本程式應由 Chrome 啟動）'); [Console]::Error.WriteLine($Usage); exit 2 }

# ---------- 設定 ----------
$ConfigPath = Join-Path $ScriptDir 'nhitw-report-writer.config.json'
$Config = $null
$ConfigError = $null
try {
    $Config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
    $ConfigError = 'config_unreadable'
}
$MaxBytes = 30MB
if ($Config -and $Config.maxHtmlBytes) { $MaxBytes = [int64]$Config.maxHtmlBytes }
$LogDir = Join-Path $env:LOCALAPPDATA 'NHITW'
if ($Config -and $Config.logDir) { $LogDir = [string]$Config.logDir }

function Write-Log([string]$requestId, [string]$action, [string]$status) {
    try {
        if (-not (Test-Path -LiteralPath $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
        $logFile = Join-Path $LogDir 'report-writer.log'
        if ((Test-Path -LiteralPath $logFile) -and ((Get-Item -LiteralPath $logFile).Length -gt 1MB)) {
            Move-Item -LiteralPath $logFile -Destination ($logFile + '.1') -Force
        }
        $safeId = ($requestId -replace '[^A-Za-z0-9._-]', '')
        $line = @((Get-Date -Format 'yyyy-MM-ddTHH:mm:ss.fffzzz'), $safeId, $action, $status) -join "`t"
        Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
    } catch { }
}

# ---------- Native Messaging 框架 ----------
function Read-Exact([System.IO.Stream]$stream, [int]$n) {
    $buf = New-Object byte[] $n
    $off = 0
    while ($off -lt $n) {
        $r = $stream.Read($buf, $off, $n - $off)
        if ($r -le 0) { return $null }
        $off += $r
    }
    return ,$buf
}

function Send-Message($obj) {
    $json = ConvertTo-Json -InputObject $obj -Compress -Depth 6
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $out = [Console]::OpenStandardOutput()
    $len = [BitConverter]::GetBytes([uint32]$bytes.Length)
    $out.Write($len, 0, 4)
    $out.Write($bytes, 0, $bytes.Length)
    $out.Flush()
}

function ConvertFrom-JsonLarge([string]$json) {
    if ($PSVersionTable.PSVersion.Major -ge 6) {
        return ConvertFrom-Json -InputObject $json -AsHashtable
    }
    # Windows PowerShell 5.1 的 ConvertFrom-Json 有 2MB 上限，改用 JavaScriptSerializer
    Add-Type -AssemblyName System.Web.Extensions
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    return $ser.DeserializeObject($json)
}

function Get-Field($msg, [string]$name) {
    if ($msg -is [System.Collections.IDictionary]) {
        # JavaScriptSerializer 回傳 Dictionary[string,object]（無公開 Contains）；Hashtable 也有 ContainsKey
        if ($msg.ContainsKey($name)) { return $msg[$name] }
        return $null
    }
    return $null
}

# ---------- 寫入邏輯 ----------
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Get-OutputDir {
    if ($ConfigError) { throw [System.InvalidOperationException]::new($ConfigError) }
    $p = [string]$Config.REPORT_OUTPUT_PATH
    if ([string]::IsNullOrWhiteSpace($p)) { throw [System.InvalidOperationException]::new('output_path_not_configured') }
    if (-not (Test-Path -LiteralPath $p -PathType Container)) { throw [System.InvalidOperationException]::new('output_path_missing') }
    return $p
}

function Test-Writable([string]$dir) {
    $probe = Join-Path $dir ('.~nhitw-probe-' + [guid]::NewGuid().ToString('N') + '.tmp')
    [System.IO.File]::WriteAllText($probe, 'probe', $Utf8NoBom)
    Remove-Item -LiteralPath $probe -Force
}

function Get-CandidatePath([string]$dir, [string]$fileName, [int]$n) {
    if ($n -le 1) { return (Join-Path $dir $fileName) }
    $stem = [System.IO.Path]::GetFileNameWithoutExtension($fileName)
    return (Join-Path $dir ('{0}-{1}.html' -f $stem, $n))
}

function Invoke-Write($msg) {
    $requestId = [string](Get-Field $msg 'requestId')
    $fileName = [string](Get-Field $msg 'fileName')
    $html = Get-Field $msg 'html'

    if ($requestId -notmatch '^[A-Za-z0-9._-]{1,64}$') { return @{ ok = $false; error = 'bad_request_id' } }
    if ($fileName -notmatch '^[^\\/:*?"<>|\x00-\x1f]{1,150}\.html$' -or $fileName.StartsWith('.') -or $fileName.Contains('..')) {
        return @{ ok = $false; error = 'bad_file_name' }
    }
    if (-not ($html -is [string]) -or $html.Length -eq 0) { return @{ ok = $false; error = 'empty_html' } }
    if (-not $html.StartsWith('<!DOCTYPE html>') -or -not $html.Contains('nhitw-report-request-id')) { return @{ ok = $false; error = 'not_a_report' } }
    $byteCount = $Utf8NoBom.GetByteCount($html)
    if ($byteCount -gt $MaxBytes) { return @{ ok = $false; error = 'too_large' } }

    $dir = Get-OutputDir
    $temp = Join-Path $dir ('.~nhitw-' + $requestId + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.tmp')
    try {
        [System.IO.File]::WriteAllText($temp, $html, $Utf8NoBom)
        if ((Get-Item -LiteralPath $temp).Length -ne $byteCount) { throw [System.IO.IOException]::new('size_mismatch') }
        for ($n = 1; $n -le 99; $n++) {
            $target = Get-CandidatePath $dir $fileName $n
            if (Test-Path -LiteralPath $target) { continue }
            try {
                # File.Move 在目標已存在時會失敗，不會覆蓋；兩個程序同時搶同一名稱時改用下一個尾碼
                [System.IO.File]::Move($temp, $target)
                return @{ ok = $true; written = $true; status = 'created'; fileName = [System.IO.Path]::GetFileName($target) }
            } catch [System.IO.IOException] {
                if (-not (Test-Path -LiteralPath $target)) { throw }
            }
        }
        throw [System.InvalidOperationException]::new('too_many_conflicts')
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
    }
}

# ---------- 主流程：讀一則訊息、回一則訊息 ----------
$requestIdForLog = ''
$action = 'unknown'
try {
    $allowed = @()
    if ($Config -and $Config.allowedOrigins) { $allowed = @($Config.allowedOrigins) }
    $stdin = [Console]::OpenStandardInput()
    $lenBytes = Read-Exact $stdin 4
    if ($null -eq $lenBytes) { exit 0 }
    $len = [BitConverter]::ToUInt32($lenBytes, 0)
    if ($len -gt ($MaxBytes * 2 + 1MB)) { Send-Message @{ ok = $false; error = 'message_too_large' }; Write-Log '' 'read' 'message_too_large'; exit 0 }
    $body = Read-Exact $stdin ([int]$len)
    if ($null -eq $body) { exit 0 }
    $msg = ConvertFrom-JsonLarge ([System.Text.Encoding]::UTF8.GetString($body))
    $action = [string](Get-Field $msg 'type')
    $requestIdForLog = [string](Get-Field $msg 'requestId')

    if ($allowed.Count -gt 0 -and -not ($allowed -contains $Origin)) {
        $resp = @{ ok = $false; error = 'origin_not_allowed' }
    } elseif ($action -eq 'ping') {
        $resp = @{ ok = $true; version = $HostVersion; configured = (-not $ConfigError) }
    } elseif ($action -eq 'check') {
        $dir = Get-OutputDir
        Test-Writable $dir
        $resp = @{ ok = $true; writable = $true }
    } elseif ($action -eq 'write') {
        $resp = Invoke-Write $msg
    } else {
        $resp = @{ ok = $false; error = 'unknown_type' }
    }
} catch [System.InvalidOperationException] {
    $resp = @{ ok = $false; error = $_.Exception.Message }
} catch [System.UnauthorizedAccessException] {
    $resp = @{ ok = $false; error = 'access_denied' }
} catch [System.IO.IOException] {
    $resp = @{ ok = $false; error = 'io_error' }
} catch {
    # 只回傳例外型別與行號（不含訊息內容，避免夾帶資料）
    $resp = @{ ok = $false; error = 'internal_error'; errorType = $_.Exception.GetType().Name; line = $_.InvocationInfo.ScriptLineNumber }
}
$statusForLog = if ($resp.ok) { [string]$resp.status } else { [string]$resp.error }
Write-Log $requestIdForLog $action $statusForLog
Send-Message $resp
exit 0
