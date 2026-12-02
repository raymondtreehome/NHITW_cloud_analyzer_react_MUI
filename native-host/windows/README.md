# NHITW 報告寫入程式（Windows）

Chrome 擴充套件產生 HTML 後，經 Native Messaging 交給本程式寫入共用資料夾。只用 Windows 內建 PowerShell，不需安裝其他軟體。

## 安裝（Chrome 所在電腦，目前使用者）

```
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 --extension-id <擴充套件ID> --output-path \\SERVER\SHARE\Reports
```

先預覽；確認後加 `--go`。移除：`install.ps1 --uninstall --go`（不動報告資料夾）。安裝後重新啟動 Chrome。

## 訊息格式

| type | 欄位 | 回應 |
|---|---|---|
| `ping` | — | `{ ok, version, configured }` |
| `check` | — | `{ ok, writable }` 或 `{ ok:false, error }` |
| `write` | `requestId`、`fileName`（`姓名-76Y男-MMDD-HHmm.html`）、`html` | `{ ok, written, status:'created', fileName }` |

永不覆蓋：檔名已存在時改存 `…-2.html`、`…-3.html`，回應中的 `fileName` 是實際寫入的名稱。

`error`：`output_path_not_configured`、`output_path_missing`、`access_denied`、`io_error`、`bad_file_name`、`not_a_report`、`too_large`、`too_many_conflicts`、`origin_not_allowed`…

## 安全設計

- 輸出路徑只由設定檔 `REPORT_OUTPUT_PATH` 決定，擴充套件無法指定。
- 檔名拒絕路徑字元、`..`、開頭為 `.`；內容必須是本報告產生器的 HTML。
- 先寫 `.~nhitw-*.tmp` 暫存檔，完成後以不覆蓋的移動放到正式檔名；失敗時清除暫存檔。
- 日誌（`%LOCALAPPDATA%\NHITW\report-writer.log`）只記時間、requestId、動作、狀態碼。不含姓名和身分證號。requestId 可對應到報告，請當作院內資料處理。
- 不接收、不保存健保雲端 Token 或 Cookie。

## 測試

```
powershell -NoProfile -ExecutionPolicy Bypass -File Test-ReportWriter.ps1
```

只使用暫存資料夾與假報告，不動登錄、不連網。涵蓋：參數守衛、新建、同名加尾碼不覆蓋、路徑穿越、非報告內容、3MB 大檔（PowerShell 5.1 JSON 上限）、暫存檔殘留、日誌不含姓名、資料夾不存在。
