# 第三方內容授權與來源

以下第三方內容適用所列的授權或其他再利用條件，排除於本儲存庫 [Apache 2.0 授權](LICENSE) 的授權範圍之外。

## STOPP/START v3

O'Mahony D, Cherubini A, Guiteras AR, et al. *STOPP/START criteria for potentially inappropriate prescribing in older people: version 3*. Eur Geriatr Med. 2023, 14(4), 625–632. Appendix 1 依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 標示使用。DOI [10.1007/s41999-023-00777-y](https://doi.org/10.1007/s41999-023-00777-y)。

`src/report/stoppStartV3.js` 逐條轉錄附錄。格式調整包括還原換行連字號、修正分欄語序、將註腳併入條文及整理為結構化資料。部分條文另改寫為程式檢核規則，報告提供中文提示。

## PREVENT 係數

`src/report/preventCoefficients.js` 的六組 10 年基礎模型係數逐值取自 Martin Mayer 的 R 套件 preventr，commit `31e742cdd569`，`R/sysdata.rda` 的 `base_10yr`，依 MIT License 使用。原始模型為 Khan SS, et al. *Development and Validation of the American Heart Association's PREVENT Equations*. Circulation. 2024, 149, 430–449。 [preventr 原始版本](https://github.com/martingmayer/preventr/tree/31e742cdd569)

```text
MIT License

Copyright (c) Martin Mayer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 食藥署藥品許可證資料與健保署藥品編碼原則

管制藥品對照表使用衛生福利部食品藥物管理署「全部藥品許可證資料集」（資料集 9122，食藥署 InfoId 36）的許可證及管制級別欄位。健保代碼對應方式取自衛生福利部中央健康保險署〈全民健康保險藥品編碼原則〉。兩項來源依政府資料開放授權條款第 1 版標示使用。 [全部藥品許可證資料集](https://data.gov.tw/dataset/9122) · [食藥署資料匯出](https://data.fda.gov.tw/data/opendata/export/36/json) · [健保署](https://www.nhi.gov.tw/) · [政府資料開放授權條款第 1 版](https://data.gov.tw/license)

## 流感高風險疾病與兒童肥胖 BMI

- `src/report/fluRiskRules.js` 的慢性病名稱與 ICD-10-CM 代碼範圍取自衛生福利部〈115 年度流感疫苗接種計畫〉附件 1「高風險慢性病人疾病代碼一覽表」（民國 115 年 7 月）。另與衛生福利部疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉第六項註 2 的代碼範圍核對。 [衛生福利部](https://www.mohw.gov.tw/) · [疾病管制署](https://www.cdc.gov.tw/)
- `src/report/bmi.js` 與 BMI 測試資料取自衛生福利部疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉（民國 114 年 8 月 1 日起適用）附件「未滿 18 歲兒童青少年 BMI 第 95 百分位一覽表」。附件以衛生福利部民國 102 年 6 月 11 日公布的〈兒童及青少年生長身體質量指數（BMI）建議值〉肥胖欄為依據。 [疾病管制署](https://www.cdc.gov.tw/) · [國民健康署](https://www.hpa.gov.tw/)

上述資料依衛生福利部政府網站資料開放宣告（政府資料開放授權條款第 1 版）標示來源。屬公文者，依〈著作權法〉第 9 條處理。 [政府資料開放授權條款第 1 版](https://data.gov.tw/license) · [著作權法第 9 條](https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9)

## CKD-EPI 2021

`src/report/riskScores.js` 的 CKD-EPI 2021 估算引用 Inker LA, et al. *New Creatinine- and Cystatin C–Based Equations to Estimate GFR without Race*. N Engl J Med. 2021, 385, 1737–1749。實作僅引用肌酸酐公式，未轉錄文獻文字。DOI [10.1056/NEJMoa2102953](https://doi.org/10.1056/NEJMoa2102953)。

## KDIGO 2024

`src/report/riskScores.js` 與 `src/report/htmlRisk.js` 的慢性腎臟病分期引用 *KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of Chronic Kidney Disease*. Kidney Int. 2024;105(4S):S117–S314。實作僅引用分期切點與風險熱圖分層，未轉錄指引原文。
