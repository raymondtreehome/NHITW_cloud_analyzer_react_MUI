# NHITW Cloud Analyzer (更好的健保雲端 2.0)

這是一個 Chrome 擴充功能，用於從健保雲端資料系統擷取資料。此工具可協助醫療專業人員更有效率地處理健保雲端資料。

## 關於這個 fork：離線 HTML 報告模組

> [!WARNING]
> **免責聲明**：這個分支是個人在診間使用時整理的做法，公開出來**僅供參考思路**。
> 報告裡的所有計算、分期、用藥提示與風險估計，都是程式依健保雲端資料（以及部分計算中醫師手填的數值）自動推導，可能因資料缺漏、院所上傳格式不同或程式錯誤而**不正確**。
> 本程式**不保證正確，不是醫療器材**，不能取代臨床判斷；使用與否、以及使用造成的後果，由使用者自行判斷與負責。作者不提供技術支援。
> 這個分支的內容與原專案作者無關，有問題請不要找原專案回報。

這個分支在原專案的 Chrome 擴充功能上，加了「換卡後自動擷取資料、產生一份離線 HTML 報告、存到共用資料夾」的功能。這樣診間的其他電腦不必登入健保雲端，也能打開報告查看。

報告的主要內容：

- 用藥推估：依處方日期、給藥天數、慢箋與餘藥資料推估目前用藥，並列出管制藥品
- 檢驗趨勢與完整歷史：結果欄只顯示數值或已知的結果符號，其他一律顯示「無法判讀」
- 輔助計算（都只是提示）：
  - KDIGO 腎功能分期：可依 CKD-EPI 2021 由 Cre 推算 eGFR，也可由同日尿微量白蛋白與尿肌酸酐推算 UACR；有疑慮時列出選項，由醫師勾選
  - ASCVD 狀態與 PREVENT 10 年風險：雲端資料只預填部分欄位，今日收縮壓、是否抽菸等要手填，計算結果會用到手填值
  - Child-Pugh：劑量調整的參考起點，須臨床確認；肝腦病變預設以「無」計分、腹水為推定，可能低估，可在頁面上手動修改
  - STOPP/START v3 老人用藥檢查（65 歲以上；只自動判斷雲端資料足以判斷的部分條文，其餘需自行評估）
  - 流感高風險族群（含兒童肥胖百分位）
  - 過敏紀錄
- 機器可讀資料：報告 HTML 內嵌 `<script type="application/json" id="nhitw-data">`，格式見 [`docs/report/NHITW-DATA-SCHEMA.md`](docs/report/NHITW-DATA-SCHEMA.md)

架構與設計取捨見 [`docs/report/ARCHITECTURE.md`](docs/report/ARCHITECTURE.md)；Windows 寫入程式與安裝方式見 [`native-host/windows/`](native-host/windows/)。
開發指令：`npm run test:report`（單元測試）、`npm run report:demo`（用假資料產生示範報告）。

**資料與個資**：報告含病人姓名、生日與部分身分證號，每次產生新檔，舊檔不會自動刪除；只能存放在院內、有權限管控的位置，並依院內規定清理。除錯紀錄不含姓名與身分證號，但可對回是哪一份報告，請當作院內資料處理。repo 裡的測試資料都是假資料或自行合成的資料。

**使用前須知**：

- 換卡自動存檔預設開啟（可在 popup 關閉自動模式），但需要在 Windows 上安裝 [`native-host/windows/`](native-host/windows/) 的寫入程式；安裝時請把報告共用資料夾改成院內的位置（範例預設為 `Z:\NHITW-Reports`）。
- `npm run build` 只產出 `dist/`。Windows 安裝腳本預期的是另外整理的安裝包結構：zip 內最外層是 `NHITW/` 資料夾（`update.ps1` 會檢查 `NHITW/extension/manifest.json`、`NHITW/writer/install.ps1` 等路徑），`NHITW/` 底下放 `setup.bat`、`setup.ps1`、`update.bat`、`update.ps1`，`extension/` 放 `dist` 的內容（以及 `controlled-table.json`），`writer/` 放 `native-host/windows/` 的寫入程式（至少要有 `install.ps1`、`Test-ReportWriter.ps1`、`nhitw-report-writer.ps1`、`nhitw-report-writer.bat`）。zip 的檔名要包含 `nhitw-report-package` 或「診間安裝包」，並放在 `%USERPROFILE%\Downloads`，`update.bat` 才找得到（例如 `nhitw-report-package-20260101a.zip`）。如果「下載」資料夾被移到其他位置，請改用 `update.ps1 --downloads <資料夾>` 指定。自行再分發安裝包時，請一併附上 `LICENSE` 與 `THIRD-PARTY-NOTICES.md`（`npm run build` 會把這兩個檔放進 `dist/`）。`dist/` 也含有 React、MUI、Emotion 等 npm 套件編譯後的程式碼，build 不會自動收集它們的授權；再分發 `dist/` 或安裝包時，請依各套件授權，從 `node_modules` 各套件的 `LICENSE` 一併附上版權與授權聲明。請參考腳本自行打包。
- 管制藥品判定需要完整的對照表 `controlled-table.json`：由 [`tools/report/build-controlled-table.mjs`](tools/report/build-controlled-table.mjs) 從食藥署資料集產生，放在擴充套件目錄（安裝包的 `extension/controlled-table.json`），格式驗證通過就會自動載入；已經有同版或更新的正式對照表時保留原本那份（示範用對照表會被正式表取代）。也可以從 popup 手動匯入。請在 popup 確認載入狀態；這台電腦完全沒有可用的對照表時，報告會註明無法辨識管制藥品。repo 只附測試用的子集，匯入時會顯示「示範用」。
- 執行測試前請先 `npm install`（部分測試會用到 `esbuild`）。瀏覽器端到端測試（`tools/report/e2e/run-e2e.cjs`）及部分單元測試，還需要另外安裝 Playwright 與 Chromium。
- 本 README 下方的安裝說明、Chrome 線上應用程式商店與 Releases 連結、聯絡方式，都屬於**原專案**，不包含這個報告模組；這個分支沒有發布到商店。

**引用的公開資料**（授權與出處詳見 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)，這些內容不適用本 repo 的 Apache 授權）：

- STOPP/START v3：O'Mahony D, et al. *Eur Geriatr Med* 2023（CC BY 4.0）
- PREVENT：Khan SS, et al. *Circulation* 2024;149:430-449（係數轉錄自 R 套件 preventr）
- CKD-EPI 2021 肌酸酐公式：Inker LA, et al. *N Engl J Med* 2021;385:1737-1749
- KDIGO 慢性腎臟病分期與風險熱圖：KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of CKD. *Kidney Int* 2024;105(4S):S117-S314
- 衛福部〈115 年度流感疫苗接種計畫〉附件 1「高風險慢性病人疾病代碼一覽表」
- 疾管署〈公費流感抗病毒藥劑使用對象一覽表〉附件「未滿 18 歲兒童青少年 BMI 第 95 百分位一覽表」
- 衛福部食藥署藥品許可證資料集（InfoId 36）、健保署全民健康保險藥品編碼原則（管制藥品對照）

授權：與原專案相同，採用 Apache License 2.0。修改過的原專案檔案在檔頭註明，完整清單見 [`MODIFICATIONS.md`](MODIFICATIONS.md)；`public/manifest.json` 的格式不允許註解，所以它的變更聲明只列在清單中。

---

## 功能特點

- 從健保雲端資料系統中擷取患者資料
- 實時處理並顯示資料
- 支援資料擷取和解析
- 使用者友善的介面設計

## 系統需求

- [Google Chrome](https://www.google.com/chrome/) 瀏覽器（其他 Chromium 核心的瀏覽器如 [Microsoft Edge](https://www.microsoft.com/edge) 亦可，但介面可能稍有不同）
- 健保雲端資料系統存取權限 (<https://medcloud2.nhi.gov.tw/>)

## 安裝說明

### 安裝說明影片(Youtube): [連結](https://www.youtube.com/watch?v=atu3LXBK6og)

### 從 Chrome 線上應用程式商店安裝

如果電腦可以連上外網，可直接至 [Chrome 線上應用程式商店](https://chromewebstore.google.com/detail/kmhlkhgagjadmoclpjomgodfbdfkifja)下載安裝本擴充功能。

### 使用 Chrome 開發人員模式安裝

1. 至本專案版本庫 Tags => Releases 下載[最新版的壓縮檔](https://github.com/leescot/NHITW_cloud_analyzer_react_MUI/releases/latest)
2. 將下載的壓縮檔解壓縮為資料夾
3. 在 Chrome 瀏覽器中，前往「管理擴充功能」頁面（或造訪網址 `chrome://extensions/`）
4. 在右上角啟用「開發人員模式」
5. 點擊「載入未封裝項目」按鈕
6. 選擇步驟 2 的資料夾（`manifest.json` 等檔案所在的資料夾）
7. 擴充功能應該已成功安裝並顯示在您的擴充功能列表中

### 從專案原始碼編譯安裝

1. 複製或下載此專案的原始碼到您的電腦
2. 開啟終端機，並進入專案目錄
3. 執行以下命令安裝相依套件並建置專案：

   ```
   npm install --omit=dev && npm run build
   ```

4. 比照上一節的步驟 3–7 在瀏覽器安裝，其中在步驟 6 選擇專案中的 `dist` 資料夾

## 使用方法

1. 安裝擴充功能後，前往 [健保雲端資料系統](https://medcloud2.nhi.gov.tw/imu/)
2. 點擊瀏覽器工具列中的擴充功能圖示開始使用
3. 按照界面指示進行操作

## 設定選項與預設值

擴充功能提供多種設定選項，可以根據使用者的需求進行個人化。以下是各類設定及其預設值：

### 一般顯示設定

- **固定顯示總覽頁面**：開啟/關閉 開啟頁面時，固定顯示「總覽」頁面
- **文字大小**
  - 標題文字大小：中 (medium)
  - 內容文字大小：中 (medium)
  - 註釋文字大小：小 (small)
- **浮動圖示位置**：右上 / 右中 / 右下

### 西藥顯示設定

- **簡化藥品名稱**：開啟/關閉 簡化藥物名稱功能
- **顯示學名**：開啟/關閉 關閉 顯示藥品學名 （註釋文字）
- **顯示診斷**：開啟/關閉顯示 ICD10 診斷 （註釋文字）
- **顯示藥理分類 (ATC5)**：開啟/關閉顯示 ATC5 藥品分類名稱 （註釋文字）
- **複製格式**：含用法用量 直式/橫式

### 藥理分類 (ATC5) 設定

- **啟用顏色標記**：開啟/關閉 ATC5 分類標記顏色
- **分類群組** （預設值，可自行新增/刪減/更改內容）
  - NSAID: 非類固醇消炎止痛藥
  - ACEI: 血管張力素轉換酶抑制劑
  - ARB: 血管張力素受體阻斷劑
  - STATIN: 他汀類藥物
  - SGLT2: 鈉-葡萄糖共同運輸蛋白-2 抑制劑
  - GLP1: 胰高血糖素樣肽-1 受體激動劑
- **顏色群組設定**
  - 紅色標記：NSAID （預設值，可自行更改）
  - 橙色標記：ARB, ACEI, STATIN （預設值，可自行更改）
  - 綠色標記：（無預設值）

### 中藥顯示設定

- **顯示診斷**：開啟/關閉 顯示 ICD10 診斷
- **顯示功效名稱**：開啟/關閉 功效名稱
- **複製格式**：含用法用量 直式/橫式

### 檢驗報告設定

- **顯示檢驗單位**：開啟/關閉 顯示檢驗單位 （註釋文字）
- **顯示檢驗參考值**：開啟/關閉 顯示檢驗的參考值 （註釋文字）
- **顯示檢驗縮寫**：開啟/關閉 顯示檢驗名稱縮寫
- **開啟異常值變色**：開啟/關閉 顯示檢驗數值異常變色，高於參考值為紅色，低於參考值為綠色
- **檢驗報告呈現方式**：直式/橫式/兩欄/三欄/依分類 顯示
- **檢驗報告複製格式**：直式/橫式

### 「總覽」頁面設定

- **用藥追蹤天數**：100 天 （預設值，可自行更改）
- **檢驗追蹤天數**：180 天 （預設值，可自行更改）
- **影像追蹤天數**：180 天 （預設值，可自行更改）
- **關注檢驗項目**：預設包含常見檢驗項目 （有固定清單，可自行選定與排序）)
- **關注影像項目**：預設包含常見影像檢查 （有固定清單，可自行選定）

## 貢獻

我們歡迎各種形式的貢獻！

### 如何貢獻

1. Fork 本專案
2. 創建您的功能分支 (`git checkout -b feature/AmazingFeature`)
3. 提交您的修改 (`git commit -m 'feat: add some AmazingFeature'`)
4. Push 到分支 (`git push origin feature/AmazingFeature`)
5. 發起 Pull Request

## 授權協議

本專案採用 Apache License 2.0 授權。詳見 [LICENSE](LICENSE) 檔案。

## 貢獻者

感謝所有對本專案做出貢獻的開發者！

- **leescot** - 專案維護者
- aszk1415
- Danny Lin
- Hsieh-Ting Lin (林協霆)

## 聯絡方式

如有問題或建議，歡迎透過以下方式聯繫：

- 提交 [GitHub Issue](https://github.com/leescot/NHITW_cloud_analyzer_react_MUI/issues)
- 查看 [GitHub Discussions](https://github.com/leescot/NHITW_cloud_analyzer_react_MUI/discussions)

---

**免責聲明**：本工具僅供醫療專業人員輔助使用，所有醫療決策應基於專業判斷。
