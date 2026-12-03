# LLM Fine Tuning on OpenAI：翻譯校閱紀錄

- 課程 ID：5637510。
- 完成：10 支影片、1,513 句組；另有 1 個文章單元，未冒充影片字幕。
- 方式：Codex 直接閱讀完整講座後翻譯為台灣繁體中文；未使用 Google、iAI 或其他翻譯 API。
- 僅寫入本課 `translations/5637510/*.json`；未修改原字幕、work、時間軸、全批 scope、建置工具或其他課程。
- 每份譯文保留來源 sourceHash，數量逐一對齊且全部非空；未發現 C0/C1 控制字元。依目前 pipeline audit 的五項規則預查，0 個旗標。主代理仍須正式建置與 check。
- 完整閱讀所有講座，並於寫入後覆核：資料清理流程、各類抽樣 110 筆、訓練 100／驗證 5／測試 5 的切分、~index.isin 排除保留資料、JSONL 一行一範例、三角色訓練／兩角色推論、檔案 ID 與模型名稱之別、每 Epoch 成本，以及準確率 52% 和提升 8% 的敘述。

## 用語

| 原文 | 譯法／處理 |
| --- | --- |
| fine-tuning | 微調 |
| base model | 基礎模型 |
| training / validation / test set | 訓練集／驗證集／測試集 |
| holdout | 保留、未參與訓練的測試資料 |
| loss | 損失 |
| overfitting / underfitting | 過度擬合／擬合不足 |
| stratified random sampling | 分層隨機抽樣 |
| uniform sampling | 均等抽樣 |
| low-rank adaptation / LoRA | 低秩適應／LoRA |
| token / epoch | Token／Epoch；保留技術辨識性 |
| ground truth | 真實標註／實際應有類別 |

## 來源疑點與保留原意

1. 40967214：原字幕多次將 LoRA 辨識為 Laura、lower 等；依整堂低秩適應脈絡校正為 LoRA。講師對 OpenAI 實作採用 LoRA 的說法是當時的推測，保留「普遍認為」「很可能」等不確定語氣，未改寫成現今已證實的產品事實。原文對低秩層、參數 1–2% 等教學簡化照原意翻譯。
2. 40967214 的網址逐段口述，保留 platform.openai.com/docs/guides/fine-tuning 的組成與各句時間位置；未合併來源句組。
3. Python API 與套件名稱的明顯 ASR 誤認依上下文校正，例如 Tick token → tiktoken、CL1 hundred K → cl100k_base、It arose → iterrows、Jason → json、not scriptable → 不支援下標存取；保留 OpenAI 類別和 openai 模組的大小寫區分。
4. 40967180：Introduction to Statistical Learning 後原字幕「Iclr」，依前後書名校為 ISLR。僅翻譯講師說明的搜尋動作，沒有實際搜尋或使用 Google 翻譯。
5. 課程錄製時的 GPT-3.5 Turbo 1106、免費額度、每千 Token 0.008 美元、每 Epoch 約 2.70 美元、模型價格倍率等全部保留原文，沒有用目前產品價格或模型版本替換。
6. 40967204：event 串列由新到舊、部分 data 為空字典、insert(0, ...) 的說明均保持；「相反現象可能是擬合不足」為講師原述，未擴寫額外教學。
7. 輸入字串 Hello world / How are you、role 值、欄位名稱與函式屬性等英文是程式資料，並非以英文代替一般譯文。多段短句承接口述的識別字，仍保留原有句組。
8. 完整翻譯後只核對本地內容，未執行帳號設定、付款、訓練或 API 呼叫；沒有保存真實 API 金鑰。

## 各講座完成數

| Lecture ID | 講座 | 句組 |
| --- | --- | ---: |
| 40967168 | Course Welcome | 30 |
| 40967172 | OpenAI Account and API Key | 189 |
| 40967180 | Dataset Processing | 232 |
| 40967186 | Dataset Statistics | 147 |
| 40967188 | Data Formatting | 219 |
| 40967192 | Training | 172 |
| 40967198 | OpenAI Platform Fine-Tuning GUI | 21 |
| 40967204 | Visualizing Losses | 131 |
| 40967206 | Application of Fine Tuned Model | 207 |
| 40967214 | How LLM Fine-Tuning Works | 165 |
