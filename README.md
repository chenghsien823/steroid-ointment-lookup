# 外用類固醇藥膏查詢工具

這是一個離線可用的單頁查詢工具。商品名與成分資料可由食藥署官方開放資料更新，外用類固醇強度則由 `data/steroid-potency.json` 的人工校對表補足。

資料匯入時會排除鼻用噴液、眼用、耳用、口內、痔瘡、陰道等非一般皮膚外用製劑。

## 使用方式

直接開啟 `index.html` 即可查詢。頁面會讀取 `data/products.js`（分級已預先算好），因此不需要啟動本機伺服器。

## 更新官方資料

在此資料夾執行：

```powershell
node .\scripts\update-data.mjs
```

腳本會下載並合併：

- 食藥署 `9123 未註銷藥品許可證資料集`
- 食藥署 `9121 藥品詳細處方成分資料集`

輸出：

- `data/products.json`
- `data/products.js`

## 修改分級表後重新分級

修改 `data/steroid-potency.json` 後執行下列指令，不需連線，會用現有的 `products.json` 重新篩選與分級：

```powershell
node .\scripts\update-data.mjs --regrade
```

## 測試

```powershell
node --test tests/potency.test.mjs
```

## 分級依據

- 主要依據：美國皮膚科醫學會（AAD）2014 異位性皮膚炎指引 Table IV（PMC4326095）。
- 指引只寫「第 3 至 4 級」時，用有區分乳膏與軟膏的回顧表細分（PMC5683272、PMC3139917、PMC11054466）。
- 文獻分級不一致、或濃度不在分級表內的品項，畫面會顯示「分級說明」。
- 美國 7 級表沒有收載的成分改標英國四級分類（例如 diflucortolone、clobetasone）或日本五級分類（prednisolone），不硬套美國級數。
- 官方資料沒有標示酯類、或文獻查不到的成分，一律標示「未分級」，不給部位建議。
- 親水性／水溶性軟膏，以及英文品名為 Cream 的軟膏，比照乳膏分級。
- 比對時以最具體的酯類為準，例如 hydrocortisone butyrate 不會被當成 hydrocortisone。

規則寫在 `scripts/potency.mjs`，分級與出處寫在 `data/steroid-potency.json`。

## 分級顯示

頁面以美國外用類固醇 7 級分類為主，但畫面用台灣使用者較直覺的中文與數字呈現：

- 美國第 1 級：非常強，最強
- 美國第 2 級：強，強效
- 美國第 3 級：中，中偏強
- 美國第 4 級：中，中等
- 美國第 5 級：中，中偏弱
- 美國第 6 級：弱，弱效
- 美國第 7 級：弱，最弱

本工具只整理藥品資訊與用藥安全提醒，不取代醫師或藥師判斷。
