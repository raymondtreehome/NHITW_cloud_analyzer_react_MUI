# nhitw-data：報告內嵌機器可讀資料（schemaVersion 1）

每份報告 HTML 內有一段資料區塊（瀏覽器不執行，不受 CSP 影響）：

```html
<meta name="nhitw-report-data-schema" content="1">
...
<script type="application/json" id="nhitw-data">{...}</script>
```

讀取方式：取出該 `<script>` 標籤內文直接 `JSON.parse`。內容中的 `< > &` 與 U+2028／U+2029 一律以 `\uXXXX` 跳脫，`JSON.parse` 後即為原文。產生程式：`src/report/machineData.js`；欄位與報告畫面的分析結果相同（`medicationAnalysis.js`、`labAnalysis.js`、`controlledDrugs.js`、`diagnosisAnalysis.js`）。

**個資層級**：與 HTML 本身相同（姓名、生日、遮罩身分證）。不含完整身分證字號、健保雲端 token。

**時間性**：資料是 `fetch.completedAt` 當下健保雲端的內容；當天 HIS 剛開的處方通常尚未上傳，不會出現。用藥 `status` 為推估，不代表病人確實服用。

## 頂層

| 欄位 | 型別 | 說明 |
|---|---|---|
| `schema` | `"nhitw-data"` | 固定值 |
| `schemaVersion` | integer | 目前 `1`；欄位有不相容變更才遞增 |
| `requestId` | string | 與 `<meta name="nhitw-report-request-id">` 相同 |
| `generatorVersion` | string \| null | 產生這份報告的擴充套件版本，例如 `報告版 20261128-ab12cd3`；與 `<meta name="nhitw-report-generator">`、頁尾相同 |
| `generatedAt` | ISO 8601 | 報告產生時間 |
| `patient` | object | 見下 |
| `fetch` | `{ startedAt, completedAt }` | ISO 8601；比對時以 `completedAt` 判斷新舊 |
| `completeness` | `{ level, issues[] }` | `level`：`complete`／`partial`（有必要來源未取得，讀取端須標示「不完整」）；`issues` 為中文說明 |
| `sources` | object | 每個來源一筆，見下 |
| `products` | array \| null | 依健保代碼彙整的品項；西藥來源未取得時為 `null`（≠ 空陣列） |
| `events` | array \| null | 逐筆藥歷；同上 |
| `controlled` | object \| null | 管制藥品；西藥未取得時為 `null` |
| `labs` | array \| null | 檢驗序列；檢驗未取得時為 `null` |
| `fluRisk` | object | 流感高風險檢核 |

讀取端必須先查對應來源的 `status`、`reason`，以及過敏區的 `unrecognizedCount`，再解讀空陣列。只有來源確認為 `no_data` 且 `reason` 為 null，才表示已查詢、回傳零筆。來源是 `success` 時，空陣列也可能代表分析後沒有可輸出的項目。

## patient

| 欄位 | 格式 | 說明 |
|---|---|---|
| `name` | string | 健保雲端 token 的 `UserName`，原樣 |
| `sex` | `"男"`／`"女"`／`""` | 先取 token `UserSex`，無法辨識時依身分證第 2 碼（1/8 男、2/9 女）；其他為空字串 |
| `birthday` | `"YYYMMDD"`／`""` | **民國年 7 碼，左補 0**（例：民國 50 年 1 月 1 日 → `"0500101"`）；不合曆法或晚於擷取日（`age` 為 null）時為空字串 |
| `age` | integer \| null | 擷取完成時足歲 |
| `maskedId` | string | 身分證前 3 碼＋`*`＋後 3 碼（例 `A12****789`） |

建議病人對應規則：`name`＋`birthday`＋`sex` 完全相符，再以 `maskedId` 前 3／後 3 碼核對 HIS 身分證；任何不唯一或不符標「待確認」，不自動套用。同一病人可能有多份報告（每次換卡新檔），取 `fetch.completedAt` 最新者。

## sources.<key>

key：`medication`、`chronicMed`、`labdata`、`medDays`、`allergy`、`patientsummary`、`chinesemed`、`surgery`、`discharge`。

HTTP 200 回應按端點的已知包裝及可辨識欄位驗證。一般清單使用 `rObject` 或 `robject`，慢箋需有 `chrDataN` 與 `chrDataY` 兩個陣列，餘藥區塊需有 `robject` 或 `rObject` 陣列。回應標示錯誤、包裝不符或必要欄位無法辨識時，來源記為 `failed`，`httpStatus` 為 200。健保雲端「查無」的官方格式仍未確認。目前只有通過格式驗證的空清單才記為零筆。

`message` 位於內部快照的 `sources.<key>.message`，顯示於 HTML 來源狀態表。`nhitw-data` 讀取端以 `status`、`reason`、`httpStatus` 判讀。

| 欄位 | 說明 |
|---|---|
| `status` | `success`／`no_data`／`failed`／`unauthorized`／`timeout` |
| `reason` | `"not_listed"`：健保雲端權限清單未列此項（通常為無紀錄，但不保證）；否則 `null` |
| `recordCount` | 筆數，慢箋及餘藥按內部清單累計 |
| `fetchedAt` | ISO 8601 \| null |
| `httpStatus` | integer \| null |

## products[]

| 欄位 | 說明 |
|---|---|
| `drugCode` | 健保藥品代碼，**原樣（僅去前後空白，不改大小寫）**，與 HIS 藥品主檔健保碼直接比對 |
| `name` | 商品名（健保雲端 `drug_ename`，空白正規化） |
| `ingredient` | 成分（`drug_ing_name`） |
| `atc7`／`atc5Name` | ATC 代碼與 ATC5 名稱 |
| `strength` | 由品名抽出的含量，例 `500MG`、`160/12.5MG`；抽不到為 `""` |
| `form`／`formClass` | `tablet`、`capsule`、`injection`、`inhalation`、`topical`、`liquid`、`granule`、`unknown`；`formClass` 把錠劑膠囊合為 `oral_solid` |
| `release` | `standard`／`modified`（緩釋）／`enteric`（腸溶）／`orodispersible`（口溶） |
| `status` | `likely_current` 可能持續使用、`supply_expired` 已超過推估供藥期間、`long_term_history` 長期使用歷史、`undetermined` 無法判定、`recent_short_term` 近期短期、`past_short_term` 過去短期 |
| `longTerm` | boolean，是否為長期型態 |
| `supplyEnd` | 推估供藥截止日 `YYYY-MM-DD` \| null |
| `gapDays` | 截止日距擷取日天數（正數＝已過期）\| null |
| `lastPrescribeDate`／`lastPrescribeHosp`／`lastPrescribeHospId` | 最近院所開立：日期、院所名稱、院所代碼（醫事機構代碼，取自健保雲端 `hosp_id`；無則 null） |
| `lastDispenseDate`／`lastDispenseHosp`／`lastDispenseHospId` | 最近藥局調劑：日期、藥局名稱、藥局代碼 |
| `latest` | 最近一筆：`date`、`hosp`、`visitType`、`kind`、`frequency`、`days`、`qty` |
| `chronic[]` | 慢箋：`issueDate`、`prescriberHosp`、`overdue`、`totalFills`、`pickedCount`、`remainingFills`、`prescriptionCoverageEnd` |
| `medDays[]` | 健保署餘藥：`remainingDays`、`endDate`、`groupCode`（只對應同成分同劑型同釋放型態） |
| `reasons[]`／`notes[]` | 判斷依據（中文） |
| `sourceIds[]` | 對應 `events[].id` |

## events[]

`id`、`source`（`medication`／`chronicMed`）、`kind`（`prescribe` 院所開立、`dispense` 藥局調劑、`inpatient` 住院）、`date`（`YYYY-MM-DD`）、`drugCode`（原樣）、`name`、`ingredient`、`atc7`、`frequency`、`days`、`qty`（處方總量，原始資料無單位）、`hosp`（院所名稱，寫法可能不一致）、`hospId`（醫事機構代碼，原樣字串；比對本院／他院請優先用此欄；無則 null。慢箋續領事件為領藥藥局的代碼）、`visitType`、`icdCode`（保留合法診斷碼的寫法，有無小數點皆可，格式異常為空字串）、`icdName`、`chronic`（`{ seq, total }` \| null）。

## controlled

`available`（false 時 `reason` 說明，例如未匯入對照表）、`table`（`source`、`version`、`demo`）、`summary[]`（`drugCode`、`name`、`level` 1–4、`latestDate`、`firstDate`、`windows`：鍵 `30`、`90`、`180`、`all`，各含 `count`、`totalQty`、`qtyMissing`、`totalDays`）、`records[]`（`drugCode`、`level`、`licenceNo`、`dateText`、`prescribeDate`、`prescribeHosp`、`dispenseDate`、`dispenseHosp`、`qty`、`days`、`frequency`）、`unknown[]`（無法判定是否管制：`drugCode`、`name`、`reason`；**不可視為非管制**）。

## labs[]

`orderCode`（1–64 碼英數、`-`、`.`、`_`，如 `FSTN-HCV`。檢驗摘要、用藥規則和風險計算共用全形轉半形、去前後空白及大寫正規化。含不合法字元、去識別規則可辨識的證號／憑證、或整欄符合舊式居留證格式（一位英文字母、A–D、一串 8 位數字）時為空字串）、`itemName`（檢驗項目名空白時採去識別後的醫令名稱）、`abbr`、`unit`（不同單位為不同序列）、`group`（重點項目分組名，其他為 null）、`latest`（`date`、`value`、`status`：`normal`／`high`／`low`／`uninterpretable`／`unknown`／`multiple`、`reference`）、`previous`（`date`、`value`）\| null、`count`。

- 同序列的 `points[]` 逐筆保留 `date`、`value`、`status`、`reference`、`hosp`、`method`，包括同日不同結果。值直接取快照原列 `snapshot.data.labdata.rObject[]` 的 `assay_value` 整欄驗證。確切數值會去除純十進位字串尾端多餘的零。無法判讀的結果以 `status: "uninterpretable"` 標示。只有合法日期的有限確切數值可繪製趨勢點，不等式保留原界限。`previous` 為更早日期的可比較確切值，須前後各有一個確切值。

- `latest` 在最新日能依採檢時間確認單筆時，保留原有的 `value`。最新日缺採檢時間而無法排序，或最後採檢時間相同時，`value` 為 null，新增 `values[]` 逐筆列出 `value`、`status`、`reference`、`hosp`、`method`。各筆狀態一致時沿用該狀態，只有全高或全低時才合標為 `high` 或 `low`。混合狀態為 `multiple`，參考值不同時 `reference` 為 null。
- 臨床採用的代表值與檢驗卡的逐筆結果各自呈現。讀取端先查 `latest.values[]`，並按 `sources.labdata.status` 確認擷取狀態。多值時即使整體狀態 `high` 或 `low`，`latest.value` 仍為 null。
- 內部序列使用正規化後的原始醫令碼、項目名及單位。被遮蔽成空字串的不同醫令碼仍分屬各自序列，HTML 與 JSON 顯示欄位照常遮蔽。去除重送列時，醫令碼以全形轉半形、去前後空白和大寫後的原值比較，其餘原欄位須完全相同。欄位順序無關。
- LDL、總膽固醇、HDL、三酸甘油脂及 CRP 比較高低前會核對院所參考區間。參考範圍換算成該列原單位後才用於高低與趨勢。未標單位的脂質參考區間以正的最大界值 ≤10 或 20–999 分辨 mmol/L 或 mg/dL。CRP 優先使用明示 mg/L 或 mg/dL，未明示時只採與檢驗單位及常見院所量級一致的區間。無法判明參考區間時為 `unknown`，不標高低。LDL 採用的參考區間已核對後，若結果確定 ≥190 mg/dL，亦標為高。
- 參考值的 `<`、`≤`、`>`、`≥` 在換算後仍保留，顯示及判讀共用同一區間。單一界限依符號決定方向，單一無符號數字無法確定方向。HDL 已知的健保括號格式 `[][＜40]`、`[][＜50]` 代表低值條件，參考下限顯示為 `≥40`、`≥50`。假資料的 `[][男＜40/女＜50]` 沿用舊版報告的 40 下限。

### 檢驗結果輸出白名單

所有檢驗結果原值輸出前先做 NFKC 正規化、去除首尾空白，並將數學負號換成半形連字號。

- 有號或無號的整數、小數及科學記號數值，可加 `<`、`>`、`≤`、`≥`、`<=`、`>=`、`≦`、`≧`。
- 比值，例如 `1:80`。
- `陰`、`陽`、`陰性`、`陽性`、`弱陽性`、`微量`、`少量`、`中量`、`大量`、`正常`、`未檢出`。
- `Negative`、`Positive`、`Reactive`、`Non-reactive`、`Not detected`、`Detected`、`Normal`、`Trace`、`Small`、`Moderate`、`Large`、`Few`、`Many`、`None`、`None seen`。
- `No growth`、`No growth after 1 day` 或 `No growth after N days`（N 為 2–99 的整數，不補零）。
- `±`、`-`、`+` 至 `++++`、`1+` 至 `4+`。

英文比對忽略大小寫。所有規則均驗證整欄。

其他結果欄值顯示「無法判讀」，包括空字串、雲端佔位字元及定義未確認的 `2.5/322`。此白名單適用於 HTML 與機器資料的檢驗結果，包括 KDIGO 的 `egfrRawValues[]` 與 Child-Pugh 的 `raw`。

## risk（2026-11-26 新增）

### 同日臨床代表值

最新的合法檢驗日以可對照的同項結果挑一筆。依明確採檢時間（`real_inspect_date`）排除同日確定較早的列，最晚時間及所有缺時間的列一起比較。先依各列完整值域判斷門檻或分帶，再在同等候選中比較換算後的數字。低鉀、低鈉、Child-Pugh 白蛋白與 PREVENT 的 HDL 取低，UACR／UPCR、高鉀、LDL、Child-Pugh 膽紅素與 INR，以及 PREVENT 的總膽固醇取高。保留不等式，數字並列時依界限方向決定。

門檻優先採能確定命中的列。沒有確定命中時，跨門檻的界限列標待確認。KDIGO 的 A 期和 Child-Pugh 採最不利的確定分帶，若其他界限可能落在更不利分帶則待確認。KDIGO 的持續異常、START-E4 與 START-J1 分別比較各自門檻。PREVENT 血脂優先用可確認的確切值。若界限確定比最不利的確切值更不利，或只有界限，欄位留白並顯示來源。

eGFR 在分期及用藥判斷一致時優先採確切值，其次依取低原則選值。確定較早的同日 eGFR 留在原值清單供核對。同日有院所或健保署報告可用時，Cre 推算值作參考。

UACR／UPCR、PREVENT 血脂及 Child-Pugh 的參與比較列有無法判讀的數值或無法換算的單位時，標為待確認。Child-Pugh 的數值無法判讀或其界限與合理範圍無交集，若該列缺時間且其他有效值已確定為最高分帶，保留該分數及來源。UACR／UPCR 完全低於非負範圍的缺時間界限可保留已確定的 A3，個別門檻也可保留確定命中。LDL-C、鉀與鈉的最晚已知時間列無法判讀、參與比較的單位無法換算，或代表值的值域無法判定門檻時，也標待確認。若不可判讀的數值只出現在缺時間的列，且其他證據已確定命中門檻，保留命中及其來源，否則標待確認。檢驗摘要卡依 `labs[].latest` 的規則顯示當日多值。

`labSelection` 格式為 `{ hosp, date, raw, unit, sameDayOtherCount }`。日期為 YYYY-MM-DD，`raw` 為通過白名單的檢驗原值，`unit` 為原單位，院所未記載時為空字串。另有同日檢驗時在畫面標「同日另有 N 筆」，數目依同項候選扣除選用列計算。KDIGO 代表值、對照、選項、UACR／UPCR，ASCVD 檢驗提示以及 Child-Pugh 的三項檢驗均可附此欄位。KDIGO 的 `chronicLabSelection` 是較早的持續性依據。PREVENT 的 `preventLabSelections` 以表單欄位為鍵。用藥條文的 `labSelections[]` 可含多個採用檢驗。醫師在頁面選出的 eGFR 選項維持只在該頁生效。

UACR／UPCR 由兩列推算時，`labSelection.raw` 為 null，`unit` 為 `mg/g`，並新增 `derived: true`、`sourceLabel` 和 `sources[]`。兩筆來源依序為尿微量白蛋白或尿總蛋白、尿肌酸酐，各含 `itemName`、`hosp`、`date`、`raw`、`unit`。`sameDayOtherCount` 在推算時是其他可用配對數。


- `kdigo.egfrStatus` 為 `confirmed`、`pending` 或 `none`。從院所或健保署 eGFR 候選列與可推算的 Cre 列中，取不晚於擷取日的最近合法檢驗日為 `egfrDate`。`egfrRawValues[]` 留存該日各 eGFR 候選的白名單值。單位衝突的 eGFR 仍是候選。名稱明確屬肌酸酐且無 eGFR 記號，或清除率名稱無 eGFR 記號，均不算 eGFR 候選。
- `confirmed` 通常代表最新日參與比較的院所及健保署 eGFR 都可判讀，完整值域落在同一 G 期，且所有自動評估的 eGFR 用藥條文結果一致。同日有可用 Cre 時作參考。最新日只有可用 Cre 時採用推算值，多筆時同樣比較 G 期與用藥條文結果，再依同日代表值規則選值。辨識單位時 `mL/mim/1.73m^2` 等寫法只把 `mim` 視為 `min`，保留原單位。`egfr` 為代表值（`value`、`op`、`date`、`source`、`origin`、`raw`、`unit`、`hosp`、`ageDays`、`labSelection`）。`origin` 為 `reported` 或 `creatinine`。`raw` 為白名單原值，推算時為 Cre 原值。同一期多筆院所或健保署結果依代表值規則，採檢時間及數值都相同時優先健保署。分期及用藥判斷一致的結果同時有確切值與界限時，兩條選值路徑均優先採確切值。
- 原待確認且有至少兩個可選的同日候選時，在畫面最多三筆的限制前，比較最新日經採檢時間篩選的全部候選。G 期及所有自動評估的 eGFR 用藥條文結果都一致，且同日界限未排除該 G 期時，自動選值並改為 `confirmed`。同日所有可判讀的界限都代入 13 條 eGFR 用藥條文。若界限與候選值的判斷不同，包括一者可判定而另一者待確認，維持待確認。跨期界限保留在原值清單，若與擬採 G 期無交集，也會阻止自動採用。同日未採用的原因保留在 `notes[]`。較舊的已確認值只供持續性判斷，或在最新日須列待選選項且有空位時補列。`egfrComparison` 為同日參考值，格式同 `egfr`。`egfrAlternatives[]` 保留確認後其餘可判讀的同日結果。每筆格式同 `egfr`，另帶 `stage`。
- 最新日有無法確認、跨 G 期或用藥條文結果不一致的候選，且無法依候選一致性選值時為 `pending`。只有無效或未來日期的 eGFR 候選也標 `pending`，`egfrDate` 為 null，`egfrRawValues` 為空。待選時 `egfr`、`egfrComparison`、G／A 分期及熱圖風險為 null，`chronic` 為 `unknown`，熱圖沒有標記。完全沒有 eGFR 候選且無可用 Cre，或檢驗來源未取得時為 `none`。`egfrIssue` 說明原因。有合法日期可採用時，無法排序的列在 `notes[]` 提示。
- `kdigo.options[]` 最多三筆，依序為最新日可判讀並可分期的院所或健保署 eGFR（確切值優先）、同日 Cre 推算、最近較舊的已確認值。同日相同 eGFR 值、界限符號及分期合併，`sourceCount` 計算當天不同院所及來源類型的組合。只對最新日候選分組，先為各 G 期保留代表。同一期有不同用藥結果時，優先保留其他可列出分期未提供的判斷。若有空位，先補同一 G 期的不同用藥結果，再補其他同日值。當日候選都列出後，仍有空位才附上較舊的確認值，標示「較舊」。分組只決定入選結果，呈現仍依上述順序。當日超過三個 G 期時採原排序的前三期，卡片的 `notes[]` 提示省略的其他分期筆數。每筆有 `source`（`reported`／`creatinine`）、`sourceLabel`、`hosp`、`date`、`value`（白名單原值）、`unit`、`egfr`（數字）、`op`、`stage`、`reason`、`older`、`labSelection`、`rules` 及 `kdigo`。`rules` 的鍵為 `STOPP-C11`、`STOPP-E1` 至 `STOPP-E10`、`START-B7`、`START-J1`，值為 true（符合）、false（不符合）或 null（條文未評估或門檻無法判定）。`kdigo` 為預算的 `{ aStage, risk, chronic, chronicEvidence }`。預設無選取。醫師勾選後，頁面更新分期、熱圖、持續性、PREVENT 和對應待確認條文，JSON 保留擷取當下的結果。A 期未知時只標 G 列。選項只有界限時，PREVENT 留白並提示手填。Cre 推算在結果文字顯示至一位小數，計算與 PREVENT 預填及數值欄位保留完整精度。
- Cre 使用成人、不含種族因子的 CKD-EPI 2021 公式。僅接受確切正值的肌酸酐和明確單位 `mg/dL`、`µmol/L` 或 `umol/L`（後兩者除以 88.4）。檢體不明時，符合 `09015C` 或肌酸酐名稱即可參與推算。項目、醫令名、檢體及方法欄任一明確為尿液、CSF、透析液或其他非血液檢體，或醫令屬尿檢（如 `09016C`），該列一律排除。矛盾時以非血液標記為準。用擷取的生日與性別，依檢驗日足歲計算，任一不明或未滿 18 歲均不推算。令 SCr 為 mg/dL，公式為 `142 × min(SCr/κ, 1)^α × max(SCr/κ, 1)^(-1.200) × 0.9938^年齡 × 性別因子`。女性的 κ、α、性別因子分別為 0.7、−0.241、1.012，男性為 0.9、−0.302、1。結果單位 mL/min/1.73 m²，來源標示「由 Cre 推算（CKD-EPI 2021）」並附檢驗日期及原值。
- `kdigo.albuminuria` 包含 `value` mg/g、`op`、`date`、`source`（UACR／UPCR）、`unit` 和 `ageDays`。UACR 優先於 UPCR，無 UACR 時以 UPCR <150／150–500／>500 mg/g 對應 A1–A3。先換算到 mg/g，同日依代表值規則。結果無法採用時留白並寫入 `albuminuriaIssue`。`op` 為 `=`、`<`、`<=`、`>` 或 `>=`。
  - 先將 `order_code` 的全形與大小寫正規化，再判斷是否符合健保格式 `/^\d{5}[A-Z]$/`。健保碼只有 `12111C`（尿微量白蛋白／ACR）、`09040C`（尿蛋白／PCR）、`09016C`（尿肌酸酐）可參與直接比值辨識或推算配對。其他健保碼無論名稱、單位或上游縮寫 `abbr` 為何，都排除於比值候選及推算，也不產生單位待確認。不符合健保格式的院所自訂碼沿用名稱、檢體與單位規則。
  - 通過醫令碼檢查後，院所直接報的比值以正規化名稱辨識。單寫 PCR／ACR 時，需有比值單位、對應醫令碼（PCR 為 `09040C`，ACR 為 `12111C`）或明確指向同項比值的醫令名。尿液檢體或尿液前綴本身不足以區別核酸 PCR。可辨識明確的名稱如 UPCR、UACR／U-ACR、中英文白蛋白或蛋白／肌酸酐，以及帶比值單位的微量白蛋白或尿總蛋白。直接報告的 mg/mmol 乘以 8.84，g/g 乘以 1,000，µg/mg（含 ug/mg）與 mg/g 等值。直接比值的參與比較列有原值無法判讀、單位缺漏或單位不相容時，標待確認。同日推算和舊值不替代該結果。
  - 同日無同項直接比值時，以同院所的尿微量白蛋白或尿總蛋白與尿肌酸酐配對。兩筆都須通過醫令碼檢查，為確切正值且採檢日合法。配對必須同採檢時間，或兩筆均無時間。院所兩列都有有效代碼時依代碼比對，至少一列缺代碼時依非空白院所名稱比對。全零遮罩視為缺代碼。
  - 從項目名、醫令名、檢體與方法欄辨識 24 小時尿、隨機／單次尿及晨尿。兩列明確為不同方式，或單列標示互相矛盾時排除。只有一列或兩列均未標方式時，依其餘配對條件判斷。可用配對有多組時，依同日代表值規則比較最晚採檢時間及缺時間的配對，取較高比值。
  - 直接比值及推算來源都檢查檢體欄、項目名與醫令名，排除明示非尿液的列。依 `tests/test_data/Fake_Data_250402.json` 的實際格式，尿檢專用醫令碼 `09016C`、`12111C`、`09040C` 只優先於檢體欄的「血液」預設值。院所自訂碼用於推算時，須有明示尿液的名稱及可換算的濃度單位。eGFR 使用前述的血液肌酸酐判斷方式。
  - 推算公式為 `分子 (mg/dL) ÷ 尿肌酸酐 (mg/dL) × 1000`。分子 mg/L 除以 10，尿肌酸酐 µmol/L（含 umol/L）除以 88.4，mmol/L 先乘以 1000 再除以 88.4。分期、持續性、START-E4 和 START-J1 採完整精度。`albuminuria` 以 `derived: true` 和 `sources[]` 記錄推算結果，畫面標示「由尿微量白蛋白與尿肌酸酐推算」或「由尿總蛋白與尿肌酸酐推算」。原始濃度留在既有檢驗區及歷史資料。
- `gStage`、`aStage` 及 `risk`（`low`／`moderate`／`high`／`very_high`）按未四捨五入的值判定。`meetsCkdByLab` 表示可判定的最新檢驗有確定異常。`chronic` 為 `yes`、`not_shown`、`normal` 或 `unknown`。持續異常以同項已確認的異常檢驗（相隔至少 90 天）為依據。eGFR 為 `confirmed` 時可用已確認的 eGFR 或 Cre 推算，UACR／UPCR 在 eGFR 為 `confirmed` 或 `none` 時可獨立確認持續異常。日期、來源與依據在 `chronicEvidence`。
- `ascvd`：`basis`（固定 `dx`）、`secondaryPrevention`（有臨床 ASCVD 診斷碼為 true，來源齊全且未見為 false，來源缺漏且未見為 null）、`incompleteSources[]`（未取得的診斷來源名稱）、`established[]`（`key`：coronary／cerebro／peripheral／revasc，`label`、`basis`（固定 `dx`）、`codes[]`）、`other[]`（`key`：diabetes／fh／ckd／ldl190，`basis`：`dx`／`lab`）。KDIGO 的 eGFR 為 `confirmed` 且有持續異常時，G3+ 的 `ckd` 提示加上 `status: "confirmed"` 、最新檢驗日 `date` 及來源 `source`（`reported`／`creatinine`）。腎功能待確認時列為 `renalPending`，含 `status: "pending"` 與 `date`（可為 null）。有 CKD 診斷碼的提示標 `basis: "dx"`。`ldl190` 以最新日 LDL-C 代表值判定 ≥190 mg/dL。已知 mmol/L 以 38.67 換算為 mg/dL。最新日有 LDL，但依同日臨床代表值規則無法確定門檻時，為 `status: "pending"` 並附 `date`。
- `preventInputs`：由雲端預填的 PREVENT 輸入（`age`、`sex`：male／female、`tcMgDl`、`hdlMgDl`、`egfr`、`dm`、`bpTx`、`statin`；`sbp`、`smoking`、`bmi` 固定為 null，需醫師在報告頁輸入）。eGFR 為 `confirmed` 且代表值確切時才預填，其餘留白，醫師可選擇 KDIGO 選項或手填。總膽固醇與 HDL-C 須有可對照的單位才預填。檢驗來源未取得或個別結果無法判讀時，相關預填值為 null，HTML 顯示原因。報告不輸出 PREVENT 結果（缺收縮壓與抽菸）。`preventInputBasis`：預填值參考的資料來源，例 `{"dm": ["dx", "med"]}`（「否」也是依未見診斷碼與用藥而來）。診斷碼來源或西藥用藥沒拿到且沒有找到糖尿病時，`dm` 為 null（不預填為否）；西藥用藥沒拿到時 `bpTx`、`statin` 也是 null。報告頁上這三項是「有／無」單選，null 時兩個都不選，醫師作答後才能計算。
- `childPugh`（2026-11-28 新增）：依可判讀的檢驗估算，作為劑量調整的參考起點，須臨床確認。
  - `estimatedScore`、`estimatedClass`（A／B／C，檢驗不齊或無法判定為 null）：總膽紅素＋白蛋白＋INR＋腹水推定值＋肝腦病變以「無」計 1 分。
  - `assumptions[]` 與卡片的自動估算假設相同，包含肝腦病變以「無」計、腹水推定的依據、可能低估分級及缺項時的限制。手算可選肝腦病變無、輕度 grade 1–2 或重度 grade 3–4，各為 1、2、3 分。手算只更新頁面。
  - `dxDependent[]`：估計值裡依診斷碼推定的項目（`ascites`、`biliary`）。**非空時表示分級受診斷碼影響，診斷碼可能為排除診斷，請提示人工確認。**
  - `scoreRange`、`classRange`：只讓腹水在 1–3 分變動的範圍；膽紅素切點與估計值相同（若 `biliary.value` 為 true，範圍也用 4／10 切點）。
  - `labPoints`（`bilirubin`、`albumin`、`inr` 各 1–3 或 null）、`encephalopathyPoints`（固定 1）、`labsComplete`、`labUnavailable`（檢驗來源未取得時為 true）、`staleLabs[]`（超過 90 天）、`labIssues[]`（`item`、`issue`：最新一筆無法計分的原因，例單位無法確定、`<3` 這類跨分帶的不等式）。
  - `bilirubinMgDl`／`albuminGDl`／`inr`：最新一筆 `{value, op, raw, unit, itemName, date, hosp, ageDays, issue}` 或 null。`value` 為換算後完整精度（mg/dL、g/dL），無法判定時為 null（不往回取舊值，參與比較的列有未標單位而無法判定的候選時，須保留疑義）；`op` 為 `=`／`<`／`<=`／`>`／`>=`。項目辨識：總膽紅素 09029C 名稱為總量（Total、T-Bil、總）或未註明種類。名稱正規化後，同時有 T／total／總和 D／I／direct／indirect／直接／間接等記號即為疑義。只含分型記號的直接、間接及結合型子項排除；白蛋白 09038C 排除尿液與比值；INR 為 08026C 名稱含 INR 的子項。單位只認：膽紅素 mg/dL、µmol/L（÷17.1）；白蛋白 g/dL、g/L（÷10）；INR 是無單位的比值，單位欄空白、`-`、`INR`、`ratio` 皆視為 INR（這是唯一接受空白單位的項目）。膽紅素與白蛋白未標單位或其他單位一律不計分（`issue`），不假設。切點在原單位比較（例 `>51.3 µmol/L` 等同 `>3 mg/dL`）。採原始檢驗列，從擷取日（台灣日期）往前找最近一天。日期不合曆法時標為無法判讀，晚於擷取日的檢驗不參與分級。所有輸出自由文字先去識別。最新一天有多筆相容結果時依代表值規則，膽紅素依擷取時適用的切點選值。膽紅素名稱同時帶總量與分型記號時不計分並標 `issue`，不往回取舊值。參與比較的列若有合併多值就不計分（單位明確且不相容的列，例 PT 秒數，不算這一項、不擋）。確切值換算後四捨五入到小數第 6 位，再依該值分帶；自動計分與頁面預填用同一個數字（例 51.300001 µmol/L → 3.000000 mg/dL → 2 分；51.300012 µmol/L → 3.000001 mg/dL → 3 分）。合理範圍：膽紅素 0.01–100、白蛋白 0.5–7、INR 0.5–15，超出不計分。不等式依開閉區間判定，只有整段可能值落在同一分帶才給分（`<2` → 1 分；`≤2`、`<3`、`≥3` → 無法判定）。
  - `ascites`：`estimate`（`none`／`mild`）、`basis`（`dx`：有 R18、K70.11、K70.31 → 推定輕度；`assumed`：無診斷碼 → 假設無）、`codes[]`、`meds[]`（spironolactone，僅線索）。
  - `biliary`：`value`、`basis`（`dx`／`default`）、`codes[]`（只有 PBC K74.3、PSC K83.01 會自動改用 4／10 切點）、`hintCodes[]`（K74.4、K74.5、K83.0：可能是 PBC／PSC 以外的膽道疾病，只提示、不切換）。
  - HTML 預先保存一般與膽道切點各自的膽紅素選值及來源。切換 PBC／PSC 時，尚未手填的欄位依當下切點重新預填，分帶待確認時清空並提示核對。已有手填值時保留並提示確認，切換也會清除上次手算分數。頁面及 `nhitw-data` 的擷取時估算保留原結果。
  - `cirrhosisDxCodes[]`：肝硬化相關診斷碼，僅供參考。

## elderly（2026-11-26 新增；65 歲以上才有，否則為 null）

`criteria`（`"STOPP/START v3 (CC BY 4.0)"`）、`evaluatedCount`（自動判斷的條數）、`results[]`（`id`：例 `STOPP-E6`、`START-C1`，對應原文條號；`drugs[]`：觸發的品項名稱，START 項為空；`evidence[]`：雲端依據文字，依診斷碼者以 `〔診斷碼〕` 開頭；`dxBased`：任一依據來自診斷碼）、`pending[]`（具有與 `results[]` 相同的欄位，列出其他必要條件仍可成立、但檢驗門檻待確認的用藥條文。eGFR 維持 `pending` 或 `none` 時可列入。K、Na、UACR 與可確認的 eGFR 使用臨床代表值比較條文門檻。代表值不確定或單位無法對照時為待確認）、`unknownAtc[]`（缺 ATC 未納入判斷的目前用藥）。條文原文在 `src/report/stoppStartV3.js`。

## allergy（2026-11-28 新增）

健保雲端「過敏紀錄」（imue0040s02）。供藥物資料庫比對開立藥品是否過敏。

- `status`：`success`／`no_data`／`failed`／`timeout`／`unauthorized`。解讀空的 `records[]` 或 `noAllergyDeclarations[]` 前，必須先查 `status`、`reason` 及 `unrecognizedCount`。**不可當作無過敏的狀態：`failed`、`timeout`、`unauthorized`（此時 `records` 為空陣列）。** `reason`：`"not_listed"` 表示健保雲端權限清單未列過敏頁籤、**本報告沒有查詢，沒有取得查詢結果**（經驗上多半是無上傳紀錄，但不保證）；`null` 且 `status` 為 `no_data` 表示查過、零筆，只代表沒有院所上傳。兩者都不代表病人沒有過敏。`unrecognizedCount`：雲端有回傳但內容完全無法辨識的筆數（沒有藥名、成分碼、類別、症狀、嚴重度）；大於 0 時不可當成查無。
- `records[]`（每筆上傳紀錄，未合併，新到舊）：
  - `drugNames[]`：上傳的藥名（`drug_name` 以 `;` 切開，去空白項），可能是商品名、成分名或藥物類別。藥名空白但有成分碼、類別、症狀或嚴重度時為 `["（藥名未填）"]`，`nameMissing` 為 true。
  - `matchKeys[]`：比對鍵（NFKC 全形轉半形、大寫、只留英數與中文，例 `PENICILLIN G SOD. inj` → `PENICILLINGSODINJ`、`ＡＳＰＩＲＩＮ` → `ASPIRIN`）；空鍵已剔除，`nameMissing` 時為空陣列。建議比對：(1) `drugIngCode` 與藥品成分碼相同；(2) 成分名的比對鍵與某個 `matchKeys` **完全相同**；(3) 只有長度 ≥4 的鍵才做互相包含比對，且只當「請人工核對」的候選；(4) 藥物類別（例 PENICILLIN 對 amoxicillin）需另建類別表，不能靠字串。
  - `drugNameRaw`：原始字串。
  - `drugIngCode`：成分碼（雲端欄位 `drug_ing_code`，常為 null）；`drugGroup`：過敏藥物類別（`allerg_drug_group`，常為 null）。
  - `symptoms[]`、`severity`（例 `3-輕度`）、`date`（上傳日 ISO；原始日期無法解析時保留原字串）、`occurDate`、`hosp`、`hospId`、`dataType`（例 健保卡上傳）、`dataSource`。
  - `uploadFlag`（`I`／`D`）、`possiblyDeleted`（`uploadFlag` 為 D 或有 `delReason`；D 的意義官方未說明，**保守起見仍應提示**）、`delReason`。
  - 欄位為固定白名單；雲端回傳的其他欄位不會輸出。所有文字欄位先去識別：先做 NFKC（全形轉半形），不分大小寫辨識身分證與新式居留證（第 2 碼 1／2／8／9，前面可緊接 ID／PID／IDNO／NO 欄標）並遮成 `A12****789`；舊式居留證（英文＋英文＋8 碼）與健保藥品代碼同形，只在前面有獨立的「居留證號／居留／ARC（含 ARC No.）／證號／統一證號／ID（含 ID No.）」欄標時才遮（欄標前面不能緊接英文字母，避免把 SOLID、LIPID 的字尾當欄標），JWT 形狀的憑證換成 `[已移除憑證]`；輸出為正規化後的文字。
- `noAllergyDeclarations[]`：藥名欄全部是明確無過敏詞（NP、NKDA、無過敏…）且沒有成分碼、類別、症狀、嚴重度的紀錄（`date`、`hosp`、`text`、`uploadFlag`、`possiblyDeleted`、`delReason`），不是過敏藥物。

## fluRisk

`anyHighRisk`（依診斷碼與年齡；不含疫苗計畫 50 歲條件）、`rulesetVersion`、`criteria[]`（`key`：`age_lt5`、`age_ge65`、`vaccine_ge50`、`chronic_icd`；`text`）、`groups[]`（`group`、`codes[]`，碼含小數點，例 `E11.21`）、`manualChecks[]`（雲端資料無法判斷、需人工確認的項目）。`obesity`（2026-11-29 新增）：肥胖之類流感患者的門檻，`ageMonths`（足月齡）、`sex`、`rule`（`adult`：18 歲以上 BMI≧30；`child_p95`：未滿 18 歲依疾管署附件第 95 百分位一覽表）、`threshold`（BMI 門檻，性別或年齡不明時 null）、`row`（查表用的年紀列，例 12.5）、`error`。判定：BMI≧30 不論年齡都符合；未滿 18 歲（或年齡不明）另以 `threshold` 判定；BMI 以完整精度比較，容許 1e-9 浮點誤差（剛好等於門檻算符合）；年齡不明且 BMI<30 為無法判定。年齡依民國生日與擷取時刻的台灣日期（UTC+8）計算，生日不合曆法或在未來時為 null；2/29 出生者非閏年 3/1 滿歲，其他月底出生者同理。身高體重與判定結果只在報告頁上，不寫進資料。

## 未確認事項

- 健保雲端是否會以 `errorCode: 0` 搭配空清單表示成功，以及僅含空字串的病人摘要預留列是否代表零筆，仍待診間除錯紀錄確認。現行兩種回應均記為 `failed`。
- 診斷來源為 `no_data` 且 `reason` 為 `not_listed` 時，權限清單未列通常代表無紀錄，PREVENT 不加確認框。若未見臨床 ASCVD，且有診斷來源因 HTTP 失敗、未授權或逾時而未取得，才要求醫師確認適用性。

## 變更紀錄

- 2026-12-02（schemaVersion 1）：Child-Pugh 頁面依切點切換膽紅素預填與來源，保留手填值。Child-Pugh、UACR／UPCR 的缺時間界限若完全超出既有範圍，保留其他已確定的最高分帶。
- 2026-12-02（schemaVersion 1）：同層界限值依完整值域比較門檻及分帶。KDIGO 分別核對 A 期與持續異常，START 條文各自選用門檻依據。PREVENT 血脂以可確認的確切值預填。
- 2026-12-02（schemaVersion 1）：同日臨床代表值比較最晚已知採檢時間與缺時間的列。缺時間的不可判讀列使尚未命中的 LDL、鉀及鈉門檻標待確認。分期和用藥判斷一致的 eGFR 優先採用確切值。
- 2026-12-01（schemaVersion 1）：UACR／UPCR 直接比值及濃度配對先查醫令碼白名單。院所自訂碼沿用名稱、檢體與單位判斷。
- 2026-12-01（schemaVersion 1）：限制尿液 PCR／ACR 的短縮寫辨識，支援 g/g 比值單位。eGFR 自動採用會核對跨期界限是否排除擬採分期。
- 2026-12-01（schemaVersion 1）：eGFR 辨識 `mim` 單位錯字。待確認選項的分期與用藥結果一致時可自動採用，`egfrAlternatives[]` 保留其他候選。`options[].kdigo` 提供離線切換熱圖及持續性的預算。
- 2026-12-01（schemaVersion 1）：UACR／UPCR 核對直接比值檢體，保留未知單位候選，推算配對以有效院所代碼為準並排除不同採樣方式。
- 2026-12-01（schemaVersion 1）：`risk.childPugh.assumptions[]` 明示自動估算的腹水及肝腦病變假設。報告頁新增肝腦病變手算選項。
- 2026-12-01（schemaVersion 1）：擴大 UACR／UPCR 直接比值辨識，同日可從尿液濃度推算。在 `kdigo.albuminuria`、`labSelection`、持續性與用藥依據保留推算標記及兩筆來源。

- 2026-11-30（schemaVersion 1）：排除明確非血液檢體，補上最新 LDL 不可判讀提示及檢驗單位核對。同日臨床改用代表值，加上 `labSelection` 相關欄位，且只合併全部欄位相同的重送列。

- 2026-11-30（schemaVersion 1）：限制 Cre 檢體、腎功能選項合併並加 `sourceCount`、臨床門檻比較同日結果、新增 `labs[].latest.values[]` 並去除重送檢驗列。

- 2026-11-30（schemaVersion 1）：新增成人 CKD-EPI 2021 的 Cre 推算及待確認 `kdigo.options[]`。檢驗值從快照原列逐筆驗證，擴充白名單與 `labs[].points[]`，總量和分型記號混寫的膽紅素名稱留待確認。
- 2026-11-29（schemaVersion 1）：eGFR 以最近有效檢驗日決定 `egfrStatus`，新增 `egfrDate` 與 `egfrRawValues[]`。KDIGO、ASCVD、PREVENT 和 eGFR 用藥條文共用該結果。新增檢驗值輸出白名單，膽紅素與 eGFR 共用項目名稱正規化。
- 2026-11-29（schemaVersion 1）：醫令欄另排除整欄符合舊式居留證格式的值。eGFR 支援等價項目名與單位，並新增 `elderly.pending[]`。
- 2026-11-29（schemaVersion 1）：保留符合字元規則的醫令碼及缺項目名時的醫令名稱，UACR／UPCR 採十進位換算，eGFR 選值前核對項目與單位。日期不明的列另提示，保留日期已確認的結果。
- 2026-11-29（schemaVersion 1）：檢驗醫令與診斷碼的格式驗證、腎功能原始列選值與衝突處理。新增 `kdigo.egfrComparison`、`egfrIssue`、`albuminuriaIssue` 與 `childPugh.labUnavailable`。
- 2026-11-29（schemaVersion 1，定稿）：移除 CHA₂DS₂-VASc／CHA₂DS₂-VA（`risk.chads`）。新增 `ascvd.incompleteSources` 與 KDIGO 檢驗的 `op`，並保留診斷來源缺漏時的未知狀態。
- 2026-11-29（schemaVersion 1）：欄標須獨立（不把英文字尾 ID 當欄標）、支援 ARC No.；PT 秒數合併列不擋 INR；6 位小數規則改為精確描述。
- 2026-11-29（schemaVersion 1）：膽紅素同日衝突改為兩種切點都檢查；有欄標的舊式居留證遮罩；同日任何合併多值不計分。
- 2026-11-29（schemaVersion 1）：`childPugh` 同日多筆不同結果不計分、確切值取 6 位小數；遮罩支援 ID 欄標、不再遮舊式居留證格式。
- 2026-11-29（schemaVersion 1）：`allergy.unrecognizedCount`、`noAllergyDeclarations[].delReason`；遮罩改為不分大小寫與全半形；`childPugh` 原單位比較、多值與名稱疑義不計分；`patient.birthday` 晚於擷取日時為空。
- 2026-11-29（schemaVersion 1）：`allergy` 文字欄位去識別、嚴重度也算過敏證據、`noAllergyDeclarations[]` 加 `uploadFlag`／`possiblyDeleted`；`childPugh` 檢驗辨識與單位規則收緊（未標單位不再假設）；`preventInputs.dm`／`bpTx`／`statin` 可為 null；年齡固定以台灣日期計算。
- 2026-11-29（schemaVersion 1）：移除 `allergy.records[].extra`（改固定白名單）；新增 `allergy.reason`、`records[].nameMissing`、`childPugh.labIssues`、`childPugh.biliary.hintCodes`、`ascvd.established[].basis`；`childPugh` 檢驗物件欄位擴充；清單型來源格式不符記為 failed。
- 2026-11-29（schemaVersion 1，新增欄位）：`fluRisk.obesity`；`fluRisk.manualChecks` 移除 BMI 項（改由報告頁輸入身高體重檢核）。
- 2026-11-28（schemaVersion 1，新增欄位）：`allergy`、`risk.childPugh`、各計算項目的 `basis`／`dxBased`（標出依診斷碼推得的項目；流感高風險例外，因公費資格本來就依健保申報診斷碼）。來源清單新增必要來源 `allergy`（失敗時報告標為不完整）。
- 2026-11-28（schemaVersion 1，新增欄位）：`generatorVersion`。
- 2026-11-26（schemaVersion 1，新增欄位）：`elderly`（STOPP/START v3）。
- 2026-11-26（schemaVersion 1，新增欄位）：`risk`（KDIGO、ASCVD 狀態、PREVENT 預填輸入）。
- 2026-11-25（schemaVersion 1，新增欄位）：`products[].lastPrescribeHospId`、`products[].lastDispenseHospId`、`events[].hospId`。

## 版本相容

**schemaVersion 1 於 2026-11-29 定稿。** 在此之前產生的 v1 報告是開發中版本（尚無讀取端使用），欄位可能與本文件不同（例如曾有 `allergy.records[].extra`）；讀取端只需支援定稿後的格式。

新增欄位不遞增 `schemaVersion`；刪除、改名或改變語意才遞增。讀取端遇到不認得的 `schemaVersion` 應停止自動比對並提示更新。
