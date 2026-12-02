# NHITW 報告寫入程式（Windows）

Chrome 擴充套件產生 HTML 後，經 Native Messaging 交給本程式寫入共用資料夾。只用 Windows 內建 PowerShell，不需安裝其他軟體。

## 實際流程：打包一次，各電腦用 setup.bat／update.bat

一般不直接執行 `install.ps1`，而是把擴充套件和寫入程式整理成一個「安裝包」zip，各電腦用 `setup.bat` 第一次安裝、用 `update.bat` 更新。使用者端的步驟見 [`INSTALL-zh-TW.txt`](INSTALL-zh-TW.txt)，它也會放進安裝包。

### 1. 打包（開發機）

```
npm install
npm run build
node tools/report/stamp-build.mjs --dist dist --build <YYYYMMDD-版本代號>
node tools/report/build-controlled-table.mjs --licence-json <食藥署 InfoId 36 解壓後的 JSON> --out controlled-table.json
```

- `stamp-build.mjs` 會把版本號寫進 `manifest.json` 的 `version_name`，擴充功能卡片、popup 和報告頁尾都會顯示這個版本號，方便核對各電腦裝的是哪一版。
- 管制藥對照表的資料來源：https://data.fda.gov.tw/data/opendata/export/36/json （下載後是 zip，要先解壓）。建議每月重新產生一次。

接著整理成下面的結構，壓成 zip：

```
NHITW/
├─ setup.bat、setup.ps1         第一次安裝
├─ update.bat、update.ps1       更新
├─ INSTALL-zh-TW.txt            給使用者看的安裝與更新步驟
├─ BUILD.txt                    版本號（一行，例如 20260101-abc1234），update.bat 預覽時會顯示
├─ extension/                   dist/ 的全部內容，再加上 controlled-table.json
└─ writer/                      本資料夾的 install.ps1、nhitw-report-writer.ps1、nhitw-report-writer.bat、Test-ReportWriter.ps1、README.md
```

- zip 的最外層必須是 `NHITW/` 資料夾。
- 檔名要包含 `nhitw-report-package` 或「診間安裝包」，例如 `nhitw-report-package-20260101a.zip`，`update.bat` 才找得到。
- 再分發時請一併附上授權文件，詳見 repo 根目錄的 README。

### 2. 第一次安裝（每台電腦）

把 zip 解壓縮，雙擊 `NHITW\setup.bat`。它會先預覽，確認後才執行：

1. 把整個 `NHITW` 資料夾放到 `C:\NHITW\NHITW`。
2. 測試共用資料夾能不能寫入。
3. 安裝寫入程式（內部呼叫 `writer\install.ps1`，擴充套件 ID 已固定，不用自己填）。
4. 打開 Chrome 擴充功能頁，並把擴充套件的路徑複製到剪貼簿。

最後在 Chrome 開啟「開發人員模式」→「載入未封裝項目」→ 貼上路徑。詳細步驟見 `INSTALL-zh-TW.txt`。

### 3. 更新

把新的 zip 放進 `%USERPROFILE%\Downloads`，雙擊 `C:\NHITW\NHITW\update.bat`。它會找出最新的安裝包，先預覽版本與共用資料夾，確認後：

1. 解壓縮覆蓋到 `C:\NHITW`。
2. 沿用原本的共用資料夾設定，重新安裝寫入程式。
3. 告訴你 Chrome 要怎麼套用新版。

下載資料夾在別的位置時，用 `update.ps1 --downloads <資料夾>`。

### 手動安裝寫入程式（不透過 setup.bat）

```
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 --extension-id jidlhmbpgkdbhnpganhohnehnfmhalkl --output-path \\SERVER\SHARE\Reports
```

擴充套件 ID 由 `public/manifest.json` 的 `key` 固定，因此每台電腦都一樣。執行後會先預覽，確認後加上 `--go` 才會真正安裝。移除：`install.ps1 --uninstall --go`（不會動到報告資料夾）。安裝後請重新啟動 Chrome。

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
