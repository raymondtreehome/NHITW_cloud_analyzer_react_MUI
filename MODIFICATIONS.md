# 變更聲明

本分支在 NHITW Cloud Analyzer 上游提交 `cad76e5` 的基礎上加入離線 HTML 報告模組。下列上游檔案均已修改。可寫註解的檔案在檔頭也有變更聲明。

## 上游檔案

| 檔案 | 修改摘要 |
| --- | --- |
| `.gitattributes` | 指定 Windows 寫入端腳本及文字文件使用 CRLF。 |
| `.gitignore` | 忽略報告示範輸出目錄 `dist-report/`。 |
| `README.md` | 開頭新增「關於這個 fork」段落：免責聲明、報告模組功能、使用前須知與引用資料。原專案的內容保留在後面。 |
| `package.json` | 新增報告測試與合成報告產生指令。頂層 `"//"` 欄位記錄變更聲明，npm 會忽略該欄位。 公開版把 repository／homepage 改成本 fork 的網址，並移除指向原專案的 bugs 連結。 |
| `public/manifest.json` | 加入報告版名稱、Native Messaging 權限與固定擴充套件 ID 所需的公鑰。Manifest 格式不允許註解，加入無法辨識的鍵會讓 Chrome 在擴充功能頁顯示警告，因此變更聲明放在本清單。 公開版把 homepage_url 改成本 fork 的網址。 |
| `scripts/build.js` | 驗證建置參數，並將根目錄的 `LICENSE` 與 `THIRD-PARTY-NOTICES.md` 複製到 `dist/`。 |
| `src/background.js` | 加入報告寫入與檢查的 Native Messaging 轉送、更新後重載及內附對照表載入。 |
| `src/components/PopupSettings.jsx` | 在 popup 插入報告操作與狀態面板。 |
| `src/contentScript.jsx` | 先掛上報告監聽，再載入資料擷取模組以接收批次事件。 |
| `src/legacyContent.js` | 擴充報告適用頁面，補上批次狀態、來源失敗分類、逾時及換卡處理。以 content script 內部匯流排傳送報告事件，記錄可重現的頁面跳轉與重繪行為。 |

## 報告模組檔案的後續修正

這些檔案由報告分支新增。下表列出後續修正。

| 檔案 | 修改摘要 |
| --- | --- |
| `docs/report/ARCHITECTURE.md` | 說明換卡、內部事件、寫入與驗證狀態，補充除錯紀錄的處理方式及尿液比值的辨識和配對規則。 |
| `docs/report/NHITW-DATA-SCHEMA.md` | 說明 Child-Pugh 估算及手算、尿液比值的檢體與配對、KDIGO 選值與熱圖欄位；變更紀錄直接描述欄位與判斷規則。 |
| `native-host/windows/INSTALL-zh-TW.txt` | 說明除錯紀錄可連回報告，須依院內資料處理。 |
| `native-host/windows/README.md` | 說明寫入端日誌的欄位及其關聯性。 |
| `src/components/ReportPanel.jsx` | 在下載除錯紀錄前顯示關聯識別及資料處理說明。 |
| `src/report/bmi.js` | 指向兒童 BMI 表的第三方來源與再利用條款。 |
| `src/report/childPugh.js` | 手算加入肝腦病變分數，輸出自動估算假設。 |
| `src/report/contentReport.js` | 從內部匯流排接收擷取與換卡通知，更正除錯紀錄與頁面路徑的註解。 |
| `src/report/debugLog.js` | 說明白名單保留的 `requestId` 可連回報告。 |
| `src/report/fluRiskRules.js` | 指向流感規則的第三方來源與再利用條款。 |
| `src/report/htmlReport.js` | 更正頁尾的資料範圍、手填輸入、識別資料與新舊檔案處理說明，附上 preventr 的 MIT 授權全文。 |
| `src/report/htmlRisk.js` | 顯示 Child-Pugh 假設與肝腦病變選項、KDIGO 熱圖與候選，並提供無候選時的原始檢驗核對提示。 |
| `src/report/index.js` | 在生成 KDIGO、PREVENT、ASCVD 及用藥提示前決定 eGFR 選值。 |
| `src/report/labAnalysis.js` | 從檢驗列擷取供尿液檢驗配對的有效院所代碼。 |
| `src/report/machineData.js` | 輸出 Child-Pugh 的 `assumptions[]` 及 KDIGO 的 eGFR 候選。 |
| `src/report/preventCoefficients.js` | 指向 preventr 係數的第三方來源及 MIT 授權。 |
| `src/report/reportScript.js` | 手算讀取肝腦病變分級，並在離線頁面同步更新所選 eGFR 的熱圖、持續性與分期。 |
| `src/report/riskScores.js` | 核對 eGFR 單位、候選與界限，預算各候選的分期、風險與持續性。 |
| `src/report/stoppRules.js` | 比較各候選的全部 13 條 eGFR 用藥條文，確定可自動採用的 eGFR。 |
| `src/report/stoppStartV3.js` | 指向 STOPP/START v3 的第三方聲明及 CC BY 4.0 授權。 |
| `src/report/urineRatios.js` | 核對直接比值的檢體、名稱及單位，按採樣方式與院所代碼配對。 |
| `tests/report/allergy-liver.test.mjs` | 驗證肝腦病變分數及分級、預設值與估算假設。 |
| `tests/report/debuglog.test.mjs` | 驗證除錯紀錄保留 `requestId`。 |
| `tests/report/disclaimer.test.mjs` | 驗證頁尾資料範圍、檔案保留和隱私說明。 |
| `tests/report/final-review-round6.test.mjs` | 驗證 eGFR 單位、界限相容性、等價候選選值、提示及離線熱圖。 |
| `tests/report/final-review.test.mjs` | 驗證肝腦病變變更後清除舊分數並正確重算。 |
| `tests/report/fixtures/controlled_table_subset.json` | 標示對照表子集為示範資料。 |
| `tests/report/public-notices.test.mjs` | 驗證 JSON 變更聲明及擴充套件 manifest 的處理方式。 |
| `tests/report/report.test.mjs` | 驗證示範對照表的警告及機器資料標記。 |
| `tests/report/urine-ratios.test.mjs` | 驗證短縮寫辨識、非尿液排除、採樣方式、院所配對及未知單位待確認。 |

## 新增檔案概述

- `src/report/` 及 `src/components/ReportPanel.jsx` 提供資料分析、報告產生、瀏覽器流程與 popup 操作。
- `native-host/windows/` 提供 Windows 寫入端、安裝及測試文件和腳本。
- `docs/report/` 記錄架構與機器資料格式。
- `tests/report/` 提供合成資料、可離線執行的單元及回歸測試。
- `tools/report/` 提供報告開發工具、資料表建置及合成端到端測試。
- 根目錄的 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 記錄第三方出處與再利用條款。
