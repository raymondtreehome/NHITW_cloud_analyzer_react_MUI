# 病患用藥與檢驗 HTML 報告：架構調查與實作方案

本報告模組建立在上游 `main` @ `cad76e5`（版本 26.0702.1）之上，上游檔案只在必要處修改，清單見 `MODIFICATIONS.md`。

## 1. 原始碼調查結果

| 問題 | 結論（出處） |
|---|---|
| 原始資料擷取與儲存 | `src/legacyContent.js` 主動 `fetch()` 14 個 API（`API_PATH_MAP`），經 `normalizeResponseData()` 統一為 `{ rObject: [...] }`，寫入 `window.lastIntercepted*Data`；全部完成後整包寫入 `localStorage['NHITW_DATA']`。 |
| 病患切換偵測 | 三路：①「請換卡再按我／請掃描再按我」連結 click → 每 500ms 輪詢 JWT `UserID`（`onPatientSwitchRequested`）；② 每 1.5s token 輪詢兜底（`startTokenPolling`）；③ 每 1s URL 輪詢（`observeUrlChanges`）。 |
| `dataFetchCompleted` 觸發 | ① 換人按鈕按下時立即以 `{ switching: true }` 觸發；② 批次 `Promise.all` 結束後以 `detail = results[]` 觸發（**不論成功與否**）；③ 設定變更時以 `{ settingsChanged: true }` 觸發；④ `localDataHandler.js` 載入本機 JSON 時觸發。 |
| 成功／失敗／無資料判斷 | 單一來源回傳 `status: success / nodata / stale`。**fetch 失敗（含 HTTP 401/403/5xx）被 catch 後改回 `nodata`**；未授權（JWT `Permission` 無該節點）也回 `nodata`；沒有逾時機制。→ 上游無法區分「失敗」與「無資料」。 |
| 病患姓名 | JWT payload（`sessionStorage['token']`）的 `UserName`；另有 `UserID`（身分證字號）、`UserSex`、`UserBirthday`（民國 YYYMMDD）。見 `tokenUtils.js`、`userInfoUtils.js`。**示範資料不含這些欄位，實際格式待現場確認。** |
| 藥物欄位 | `medication`（imue0008s02）：`drug_date`、`hosp`（`院所;就醫類別;院所代碼`，類別含 門診／藥局／住診／急診）、`drug_code`（健保代碼）、`drug_ename`、`drug_ing_name`、`drug_ing_code`、`drug_atc7_code`、`drug_atc5_name`、`drug_fre`、`day`、`qty`、`drug_left`、`icd_code`… **無計量單位欄位。** |
| 慢箋欄位 | `chronicMed`（imue0008s05）回 `{ chrDataN, chrDataY }`，`sort_code` 1/2/3 規則已記於 `src/legacyContent.md`。**原專案示範資料沒有慢箋樣本**，本分支以 `tests/report/fixtures/chronicMed_synthetic.json` 合成。 |
| 餘藥 | `medDays`（imue0120s01）：`ingredient`（含劑型描述，如「緩釋錠劑膠囊劑」）、`drug_group_code`、`pres_med_day`、`edate`。以成分群組為單位，**沒有健保藥品代碼**。 |
| 檢驗欄位 | `labdata`（imue0060s02）：`order_code`、`assay_item_name`、`assay_value`、`unit_data`、`consult_value`、`assay_method`、`real_inspect_date`… |
| 可重用的匯出／報告 | 只有 popup「下載 JSON」（`getPatientData`，檔名含身分證字號）與 `nephroReportBuilder.js`（腎臟科文字報告），沒有 HTML 報告。 |
| 特定管制用藥 | JWT 節點 2.2 存在，但上游**沒有對應 API**（`NODE_TO_DATA_TYPE` 未列）。 |
| 授權 | 上游 Apache-2.0。直接相依：React 19、MUI 6（MIT）、@mui/x-charts 8（MIT）、react-markdown（MIT）、vite／esbuild（MIT）。報告模組**不新增任何相依套件**，HTML 不嵌入任何第三方程式碼。 |

## 2. 直接重用的上游模組

| 模組 | 用途 |
|---|---|
| `medicationProcessor.parseChronicMedCycles()` | 慢箋 cycle、第 N/M 次、效期判讀 |
| `medicationProcessor.rocToGregorianDate()` | 民國日期 |
| `labProcessor.processLabData()`（`labProcessorModules/*`） | 去重、縮寫、數值正規化、參考範圍、自訂參考範圍、異常判讀 |
| `legacyContent.js` 的擷取與 normalize | 沿用擷取流程，為報告補上來源狀態與換卡處理。 |

## 3. 報告產生與寫入模組

報告產生、示範工具及 Windows 寫入端各自獨立，瀏覽器接線見第 7 節。

```
src/report/            報告產生器（純 JS，無 React、無 chrome.*，可在 Node 與 content script 執行）
  snapshot.js          資料契約（JSON Schema + 驗證）、來源狀態、完整度判斷
  medicationAnalysis.js 長期用藥狀態、慢箋整合、依商品／依成分檢視、餘藥對應
  labAnalysis.js       檢驗時間序列（沿用 labProcessor）
  controlledDrugs.js   管制藥品（官方對照表）、期間累計
  fileNaming.js        檔名、院內短識別碼
  htmlReport.js / reportScript.js  自包含 HTML 與內嵌互動腳本
  index.js             generateReport(snapshot) → { html, completeness }
tools/report/          示範報告產生器
native-host/windows/   Windows 寫入程式（Native Messaging host，PowerShell，不需安裝其他軟體）
tests/report/          node:test 單元測試與合成 fixture
```

## 4. 關鍵規則

- **長期用藥狀態**（`medicationAnalysis.js`）：以健保代碼為商品單位，綜合「回看 365 天內開立日期數、累計天數、單次天數、慢箋、健保署餘藥」判斷是否長期型態；再以推估供藥截止（各次 `日期 + 天數 − 1` 最大值）、寬限期（max(7, 最近天數×25%)）、慢箋處方可涵蓋期間、餘藥天數判斷目前狀態。分為：可能持續使用／已超過推估供藥期間（斷 ≤180 天）／長期使用歷史／無法判定（重複開立但為 PRN 或缺天數）／近期短期／過去短期。每筆結果附 `reasons`、`notes`、`sourceIds`。
- **院所開立 vs 藥局調劑**：`hosp` 類別「藥局」= 實際調劑；慢箋 sort 1 = 原處方、sort 3 = 續領（`rel_date` 為實際領藥日）。慢箋 pickup 與同日同藥碼紀錄去重。
- **不合併**：依成分檢視時，組內再依「劑型大類 + 緩釋／腸溶／口溶 + 含量」分列，供藥期間不跨配方；餘藥只對應同成分、同劑型、同釋放型態。
- **檢驗**：序列鍵 = 醫令碼 + 項目名 + 單位（大小寫正規化）。不同單位分開；同序列不同方法分線並加註。
- **KDIGO 尿液比值**：先將醫令碼的全形與大小寫正規化。符合健保格式 `/^\d{5}[A-Z]$/` 的列，只有 `12111C`、`09040C`、`09016C` 可參與 UACR／UPCR 的直接辨識與濃度配對。其他健保碼一律排除，即使項目名、醫令名、單位或上游縮寫看似比值，也不會觸發單位待確認。院所自訂碼沿用名稱及單位規則。已辨識為直接比值且單位不明時標待確認。直接比值與推算來源都核對檢體欄、項目名及醫令名，排除明示非尿液的列。依 `tests/test_data/Fake_Data_250402.json` 的實際格式，這三個尿檢醫令碼優先於檢體欄的「血液」預設值。
- 同日無同項直接比值時，從同院所、同採檢日、同採檢時間或均無時間的尿微量白蛋白或尿總蛋白與尿肌酸酐配對。兩列都有有效院所代碼時依代碼，缺一側時比名稱。比對項目名、醫令名、檢體與方法欄的採樣方式，排除明確不同或單列標示互相矛盾的組合。eGFR 的血液肌酸酐規則見資料格式。KDIGO 及 START 用藥提示沿用同一 UACR 代表值與來源，檢驗區仍依原始列顯示。
- **管制藥**：健保代碼依健保署〈全民健康保險藥品編碼原則〉（第 1 碼證別碼、第 2–7 碼證號；第 2 碼 A/B/C/D 為品質代碼、代表證號首位 0）換算許可證，再查食藥署許可證資料集（InfoId 36）的「管制藥品分類級別」。對照表由 `tools/report/build-controlled-table.mjs` 產生，popup「匯入管制藥表」載入。2026-11-18 資料：可對應的管制證 1,835 鍵、同號級別衝突 0；13 張證別不在編碼原則表內（藥陸輸、成製），其同號 A/B 鍵標為無法判定。查無許可證、專案進口（X）、第 2 碼無法換算者一律「無法判定」並另列，不視為非管制。沒表 → 明示「無法辨識」。數量只在同健保代碼內加總；院所開立與 3 天內同量藥局調劑配對、只算一次。
- **歷次診斷與流感高風險檢核**（`diagnosisAnalysis.js`、`fluRiskRules.js`）：診斷碼取自西藥、中醫、手術、出院紀錄（檢驗、影像無診斷碼），同次就醫只算一次。高風險慢性疾病代碼逐字轉錄自〈115 年度流感疫苗接種計畫〉附件 1 與〈公費流感抗病毒藥劑使用對象一覽表〉第六項（兩者相同，測試逐項比對官方原文）。年齡：未滿 5 歲、65 歲以上（抗病毒藥劑第四項）；疫苗計畫 50 歲以上（接種年減出生年）另列，不算重症高風險。免疫抑制劑僅以目前用藥 ATC L04 作輔助提示。重大傷病、孕產、BMI、罕病列為需人工確認。限制：雲端只有有用藥／處置的就醫主診斷。每年新版公告需更新規則檔。中醫、手術、出院為選用來源，失敗時只標示診斷清單不完整。
- **失敗 ≠ 無資料**：來源非 success/no_data 時，該區塊顯示「未取得」，報告頂端標示不完整。
- **安全**：所有資料文字經跳脫；唯一的 `<script>` 為固定字串，CSP `default-src 'none'` + `script-src 'sha256-…'`；不引用外部資源；快照驗證拒絕 JWT、Bearer、完整身分證字號。
- **檔名**（2026-11-23 決定）：`姓名-年齡Y性別-MMDD-HHmm.html`（例：王小明-76Y男-1123-0930.html），年齡為擷取時足歲、性別無法辨識時省略，時間為資料擷取完成時間；不用金鑰、不含身分證片段。每次都寫新檔、永不覆蓋，醫師看時間最新的一份。

## 5. 寫入端

見 `native-host/windows/README.md`。路徑只由本機設定檔 `REPORT_OUTPUT_PATH` 決定。先寫暫存檔，再以不覆蓋方式移至正式檔名，同名時自動加 -2、-3。日誌不記姓名、檔名或內容，但 `requestId` 可對應到報告，請當作院內資料處理。

## 6. 擷取結果與換卡處理

`legacyContent.js` 中的 `[報告模組]` 區塊處理下列情境。

1. **擷取失敗**時，上游 UI 仍讀到空資料，報告依失敗原因取得 `failed`、`unauthorized` 或 `timeout`。
2. **批次尚未結束即換卡**時，登記補抓，等前一批結束後再擷取新病患的資料。
3. **批次完成**時，報告透過 content script 內部匯流排取得起訖病患識別與來源狀態，再核對目前 token。報告控制器也透過同一匯流排取得換卡通知並切換狀態。
4. **擷取逾時**由 `AbortController` 中止請求，預設 30 秒，回傳 `timeout`。
5. 上游 `mergeChronicMedIntoGroups` 假設「medication 沒有藥局紀錄」，但示範資料中藥局紀錄存在，可能造成慢箋續領重複列（只影響上游 UI，報告模組已自行去重）。
6. 換卡後「按鈕輪詢」與「token 輪詢」都會偵測到新病患；第一批很快完成時會整批再查一次（重複查詢健保雲端、產生重複報告）。已改為按鈕輪詢發現 token 輪詢已處理同一位病患就略過。
7. 實測確認病患沒有西藥紀錄時，換卡後會停在 `IMUE1000/IMUE0009`。擷取會在 IMUE0009 及 IMUE1000 下其他資料頁啟動（登入頁除外）。
8. 健保雲端可能重繪「請換卡再按我」連結，因此在 document 的 capture 階段監聽點擊。

## 7. 瀏覽器接線與驗證

| 檔案 | 角色 |
|---|---|
| `src/legacyContent.js` | 失敗分類與 30 秒逾時、換卡後補抓及去除重複擷取；透過內部匯流排發送報告事件，透過 `dataFetchCompleted` 通知上游 UI。 |
| `src/report/reportBus.js` | content script bundle 內的 `EventTarget`，傳送換卡、略過擷取、批次開始、來源完成及批次完成通知。 |
| `src/report/fetchStatus.js` | HTTP 401/403 → unauthorized、其他 HTTP → failed、Abort → timeout |
| `src/report/batchSnapshot.js` | 批次結果 → 快照（深複製、遮罩身分證、不含 token） |
| `src/report/reportController.js` | 狀態機 IDLE…COMPLETED／PARTIAL／FAILED；起訖病患與目前 token 一致且無 stale 才建快照；同快照只存一次；產生鎖以每份報告為單位 |
| `src/report/contentReport.js` | content script 接線；先於 legacyContent 載入以免漏接事件 |
| `src/background.js` | `nhitwReportSave` → `chrome.runtime.sendNativeMessage` 一次性呼叫；只接受本擴充套件的請求 |
| `src/components/ReportPanel.jsx` | Popup 頂端：狀態、各來源狀態、「產生 HTML 報告」／「再存一份」、自動模式開關、檢查共用資料夾、匯入管制藥對照表 |
| `public/manifest.json` | 新增 `nativeMessaging` 權限；加入固定公鑰 `key`，擴充套件 ID 固定為 `jidlhmbpgkdbhnpganhohnehnfmhalkl`（未封裝載入時各電腦相同，寫入程式 allowed_origins 才能預先設定） |

Service Worker 生命週期：報告在 content script 產生（分頁存在即存活）；背景只做一次性 `sendNativeMessage`，回應前 Chrome 會保持 Service Worker 存活，不需要長駐記憶體。

### 測試期輔助（2026-11-23）

- **頁面狀態條**（`pageIndicator.js`，popup 可關）：健保雲端頁右上角小條，不是彈出視窗、不擋點擊、不顯示姓名。擷取中「擷取中 n/10…請勿取卡」→ 擷取並核對完成「✓ 擷取完成，可取卡」→「可取卡｜報告已儲存」。產生與儲存不需要卡片。
- **擷取中取出健保卡**：批次結束時 token 消失或過期 → 不產生報告，狀態 FAILED，提示「請重新插卡後按『請換卡再按我』」。token 仍在但部分 API 回 401 → 報告照存並標示不完整。實際健保雲端在取卡後的行為（token 是否立即失效、API 回什麼）需現場以除錯紀錄確認。
- **除錯紀錄**（`debugLog.js`，popup 可關、可下載 JSON、可清除）：switch_clicked、batch_started（按鈕到開始擷取 ms）、source_done（各來源耗時、狀態、HTTP 碼、筆數）、batch_completed／batch_discarded（擷取總耗時、按鈕到完成 ms、token 狀態、各來源摘要）、save_done（產生 ms、儲存 ms、HTML 大小、寫入結果、按鈕到存檔完成 ms）、state 變化。依欄位白名單保留最多 500 筆。不含姓名和身分證號。requestId 可對應到報告，請當作院內資料處理。
- **性別**：token UserSex 無法辨識時，以身分證第 2 碼判斷（1/8 男、2/9 女），其餘不推測。

### 驗證

- `npm run test:report` 使用合成資料驗證報告及狀態機，涵蓋完整、部分失敗、全部失敗、擷取中換人、連續換人與慢速存檔、模式 B 重複點擊及寫入失敗。
- `tools/report/e2e/run-e2e.cjs`：載入打包後的擴充套件，攔截 medcloud2 回傳假頁面／假 JWT／示範資料，模擬寫入程式寫入暫存資料夾；驗證病患甲自動存檔 → 按「請換卡再按我」→ 病患乙（檢驗 HTTP 500）自動存檔並標示不完整、兩份資料不混用、不含身分證與 token、沒有對外連線、每位病患只有一份。需要 Playwright：`NODE_PATH=<playwright 的 node_modules> node tools/report/e2e/run-e2e.cjs`。

### 診所版交付

`npm run build` → `node tools/report/stamp-build.mjs --dist dist --build <YYYYMMDD-sha>` → 打包已蓋章的 `dist`。打包時以 `stamp-build.mjs` 寫入 `manifest.json` 的 `version_name`。交付前核對已安裝擴充套件版本、合成報告的 meta、頁尾與 `nhitw-data.generatorVersion` 一致。

健保雲端「查無」的官方格式尚未確認。來源回應依各端點的已知結構驗證，只有合格的空清單算零筆。無法辨識的回應標示擷取失敗。

## 8. 待確認／BLOCKED（逐項，依需要先後）

| # | 項目 | 狀態 | 需要什麼 |
|---|---|---|---|
| 1 | 檔名方式 | 已決定 | 姓名＋擷取時間，永不覆蓋（2026-11-22） |
| 2 | 管制藥品官方對照 | 已完成 | 健保署編碼原則＋食藥署 InfoId 36；建議每月重新產生對照表 |
| 3 | 管制藥計量單位 | **BLOCKED** | imue0008s02 無單位欄位；需確認「特定管制用藥」專區 API 是否提供單位與調劑資料 |
| 4 | 特定管制用藥專區 API | **BLOCKED** | 上游未擷取，不猜測端點；需院方核准後提供去識別化的回應結構 |
| 5 | 病患姓名欄位 | 待資料格式驗證 | JWT `UserName` 實際格式（全形、罕用字、長度） |
| 6 | 慢箋真實格式 | 待資料格式驗證 | 去識別化樣本，驗證合成 fixture 的欄位 |
| 7 | 擷取完成時點 | 待診間驗證 | 換卡後 token 更新時點、各 API 完成順序、Chrome 最小化時是否照常（背景分頁計時器會被節流） |
| 8 | 共用資料夾 | 待診間驗證 | UNC 路徑、Chrome 電腦登入帳號對該資料夾的寫入權限 |
| 9 | Windows 寫入程式驗證 | 已通過 | 以假報告驗證本機路徑與 SMB 共用路徑。PowerShell 5.1 的字典鍵檢查採用 `ContainsKey`。共用資料夾上線前可用 `Test-ReportWriter.ps1 --output-dir <UNC>` 重現驗證。 |
| 10 | ExecutionPolicy | 待院方 IT | 若群組原則禁止 `-ExecutionPolicy Bypass`，需程式碼簽章 |
