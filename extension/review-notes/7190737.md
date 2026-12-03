# AI Document Intelligence：字幕翻譯校閱紀錄

- 課程 ID：7190737。
- 全課完成：91 支影片、4,595 句組。另有 0 個文章單元（不以影片字幕計數）。
- 翻譯方式：Codex 逐堂完整閱讀工作檔上下文，直接翻譯為台灣繁體中文；未使用 Google、iAI 或其他翻譯 API，沒有摘要、英文複製或佔位充數。
- 寫入範圍：只有本課 `translations/7190737/<lectureId>.json` 與本紀錄；未修改原字幕、work、來源 hash、時間軸、其他課程、全批 scope 或建置工具。未建置／發布、未開瀏覽器、未執行課程內的付款、API、訓練或系統命令。
- 完整性檢查：91 個講座 ID 精確對應；每檔 sourceHash 與 work 相同、句數相同、全部非空；C0/C1 控制字元 0。現行 pipeline audit 五項規則預查最終 **0 旗標**。正式 build/check 仍由主代理執行。
- 預查發現的 5 項已逐項回看來源並修正：56420105 cue37 補足排序後處理說明；56466021 cue2 補足 get_claim_schema 命名說明；56504283 cue25 保留 record 識別字並加上指涉；56513593 cue114 保留三個查詢欄位並以中文說明；56513609 cue28 補足列印 agent_response 的口述。未只為通過檢查而更改 hash 或時間。

## 術語

| 原文 | 採用譯法／保留方式 |
| --- | --- |
| RAG | 檢索增強生成／RAG |
| agent | 代理程式；agentic AI 為代理式 AI |
| embedding | 嵌入向量 |
| chunk | 文字區塊／區塊；chunking 為分塊 |
| metadata | 中繼資料 |
| vector store | 向量儲存庫 |
| cosine similarity / distance | 餘弦相似度／餘弦距離 |
| claim | 理賠；ID 與欄位識別字維持原拼字 |
| schema | 結構描述；JSON Schema、Pydantic 類別名保留 |
| grounded answer | 有依據／有文件依據的回答 |
| guardrail / audit trail | 護欄／稽核軌跡 |
| ML-ready | 機器學習就緒／適合機器學習 |
| pipeline / orchestration | 管線／協調流程 |
| dataframe | DataFrame |
| null / None / NaN | 依 JSON、Python、pandas 情境保留，未混為同一識別字 |

## 各章語意校閱

已逐堂讀完整講座上下文並逐句翻譯。另對每章開頭、中段、結尾共 27 個樣本重新比對中英，並覆核以下重要內容。

1. **第 1 章（6 支）**：五層架構、從 PDF 到 RAG／結構化 CSV／代理工具／FastAPI／React 的關係；醫療理賠與營收流失應用；講師自述經歷與 GitHub 策略。沒有把課程宣傳敘述改成實測結論。
2. **第 2 章（11 支）**：每份 PDF 對應文字檔、同一 claim ID 合併、頁碼標記、UTF-8、遞迴搜尋與已存在時略過；可選取文字 PDF 與掃描影像 OCR 的區別。保留 5 筆理賠、每筆約 9 份文件與示範中 44 份 PDF 的各自語境。
3. **第 3 章（7 支）**：最大 1,000 字元、重疊 150、下一區塊從 850 開始；chunk_size 必須大於 0、overlap 必須小於 chunk_size；required fields／空文字檢查；21 區塊、最後長度 649、另一例 376、平均 983。
4. **第 4 章（16 支）**：manifest、必要欄位驗證與漏 return 修復；99 區塊／5 筆理賠；ChromaDB collection、PersistentClient、`hnsw:space=cosine`；餘弦相似度 [-1,1]、距離 [0,2]，1−0.92=0.08；Top-K、zip 四組結果、只預覽 300 字元；避免重複嵌入的條件與成本。
5. **第 5 章（12 支）**：問題正規化、JSON 快取、快取命中直接回傳、未命中才檢索；來源編號與上下文；不相關問題安全回應；距離門檻 1.25、temperature=0；加上 claim ID 過濾前後的行為差異。Bill Gates／護照問題是文件無資料時的示範，未擅自補答案。
6. **第 6 章（18 支）**：Optional Pydantic 欄位、JSON 僅輸出要求與缺欄用 null、model_validate／model_dump、JSON／CSV 轉換；1,87,500 盧比按原例保留；必要欄位、金額 >0、核准金額不可為負或超過總額；重複 claim ID、資料品質摘要、資料字典、處理摘要與 is_ml_ready 條件。
7. **第 7 章（11 支）**：規則式／LLM 代理區別、唯讀工具與破壞性要求封鎖；預設查詢上限 10、最大 20；pd.isna→None；getattr、欄位選取、大小寫不敏感比對；運算子正規化、value_column 欄位比較、排序與動態查詢；工具白名單、Python 驗證後才執行、原始結果與最終回答一併稽核；盧比而非美元的指定規則。
8. **第 8 章（9 支）**：FastAPI DTO、Pydantic 限制、CORS 預檢與本機／正式網域差異、GET／POST、HTTP 500／503／404、RAG 與 agent 請求；health 端點缺漏修復；後端連接埠 8001、Vite 5173；React 成品是加值前端示範，沒有聲稱本代理已實際安裝測試。
9. **第 9 章（1 支）**：Bonus 是後續 AI 系統設計／MLOps 課程介紹，保留 MLflow、DVC、Docker、Kubernetes、AWS EKS、Gradio 與重新訓練敘述，未把它們當成本課已實作產物。

## 來源疑點與處理原則

- 原字幕把 RAG 辨識成 RAC／rack／rag 等，把 ChromaDB、Pydantic、PyMuPDF、fitz、pdfplumber、python-dotenv、uvicorn、CORS middleware、Vite 等拆錯或誤認，依完整講座技術脈絡校正。API、類別、方法、欄位、路徑、版本保持原名與大小寫。
- 程式口述中的 `get text`、`read CSV`、`model dumb`、`absurd/upset` 等，依 Python／Chroma 上下文譯為 `get_text`、`read_csv`、`model_dump`、`upsert`。僅根據上下文校譯，未執行課程原始碼，也未額外驗證遠端儲存庫內容。
- Claim、claim ID、policy number、patient name、claim status 依前後語境處理；`claim_dataset.csv` 與誤寫 `claims_dataset.csv` 的修復過程照講師敘述保留。
- 印度數量詞 lakh 譯為 10 萬，3／5／10 lakh 分別為 30／50／100 萬，並保留盧比貨幣語境；未轉換匯率。
- 原文「5、6、7 rows」是口語列舉少量列數，不誤譯為 567 列；實際五筆範例與未來 50,000 筆情境分開呈現。
- 部分影片講師在編碼時自我修正、暫停偵錯、補括號與調整參數，均保留其先後與否定條件；不以後來修好的程式悄悄覆蓋前面口述。
- 有些課程演算法、效能、正式環境等說法是講師教學敘述，譯文忠實表達，未新增本代理的產品驗證、效率保證或當前規格。
- 網址與識別字有口述／ASR 限制，GitHub 講師名稱依 Rahul Sahay 校譯；未另瀏覽驗證網址，不應把字幕裡的口述網址當作已測試連結。

## 講座完成清單

| 章 | Lecture ID | 講座 | 句組 |
| --- | --- | --- | ---: |
| 1 | 56332751 | Introduction | 40 |
| 1 | 56332757 | About the Project | 73 |
| 1 | 56347855 | Understanding Folder Structure | 57 |
| 1 | 56348057 | Understanding Readme File | 58 |
| 1 | 56519517 | Github Strategy | 28 |
| 1 | 56519531 | About Me | 34 |
| 2 | 56376467 | Introduction | 39 |
| 2 | 56376475 | Creating Folder Structure | 26 |
| 2 | 56376481 | Creating Requirements.txt file | 39 |
| 2 | 56376485 | Setting up Python Env & Installing Requirements | 24 |
| 2 | 56376489 | Understanding the PDF Data | 22 |
| 2 | 56376491 | Extracting Text from PDF | 95 |
| 2 | 56376493 | Processing PDFs | 90 |
| 2 | 56376495 | Combining Texts in One Claim File | 125 |
| 2 | 56376499 | Removing the noise from Extracted Text | 32 |
| 2 | 56380795 | Creating the Main Program | 101 |
| 2 | 56380801 | Text Extraction Demo | 41 |
| 3 | 56383301 | Introduction | 25 |
| 3 | 56383307 | Creating Chunks | 59 |
| 3 | 56383311 | Building Chunk Records for Metadata | 37 |
| 3 | 56383317 | Applying Chunking on Cleaned Files | 80 |
| 3 | 56383323 | Validating Chunk Records | 41 |
| 3 | 56383327 | Validating Chunk Files | 53 |
| 3 | 56383331 | Chunking Demo | 51 |
| 4 | 56420097 | Introduction | 22 |
| 4 | 56420101 | Creating Chunk Loader Helper Methods | 55 |
| 4 | 56420103 | Loading Valid Chunks | 34 |
| 4 | 56420105 | Creating the Chunk Manifest File | 45 |
| 4 | 56420109 | Saving the Chunk Manifest File | 46 |
| 4 | 56420111 | Wiring up with Main File | 43 |
| 4 | 56420115 | Fixing the Manifest Creation Issue | 41 |
| 4 | 56420121 | Creating AppSettings File | 44 |
| 4 | 56434609 | How Cosine Similarity Powers AI Search | 55 |
| 4 | 56434621 | Creating Embedding Client and Chroma Collection | 57 |
| 4 | 56434637 | Creating helper methods to check chunk existence | 92 |
| 4 | 56434647 | Creating Chroma Db Vector Store | 61 |
| 4 | 56434657 | Searching the Vector Store | 72 |
| 4 | 56434667 | Printing the search results | 25 |
| 4 | 56434679 | Creating API Keys and Wiring up Main File | 59 |
| 4 | 56434689 | Vector Store Demo | 35 |
| 5 | 56449549 | Introduction | 30 |
| 5 | 56450161 | Creating Caching Layer for QA Pipeline | 68 |
| 5 | 56450163 | Building Source References using Metadata | 60 |
| 5 | 56450167 | Building the Relevant Context | 61 |
| 5 | 56450169 | Building the RAG Prompt | 37 |
| 5 | 56450171 | Building RAG Q&A with Context | 46 |
| 5 | 56450177 | Wiring up RAG Q&A with and without context | 53 |
| 5 | 56452727 | Printing RAG Answer | 30 |
| 5 | 56452731 | Saving the RAG Answers to Cache | 27 |
| 5 | 56452735 | Wiring up the Main File | 41 |
| 5 | 56452747 | Fixing the Main File Issue | 30 |
| 5 | 56452761 | RAG Q&A Demo | 35 |
| 6 | 56466015 | Introduction | 17 |
| 6 | 56466017 | Creating the Claim Schema using Pydantic | 44 |
| 6 | 56466021 | Creating method for getting and saving schema | 29 |
| 6 | 56466027 | Wiring up Main file with Claim Schema | 24 |
| 6 | 56466035 | Building Extraction Prompt and Loading Claim Records | 106 |
| 6 | 56466037 | Extracting Claim Records from Text | 44 |
| 6 | 56466041 | Extracting Claim Records from Cleaned Claims | 91 |
| 6 | 56466045 | Saving the Records as JSON and CSV | 64 |
| 6 | 56466049 | Wiring up Main File to generate ML Ready CSV Dataset | 46 |
| 6 | 56485855 | Validating Claim Record | 59 |
| 6 | 56504283 | Validating Claim Records | 79 |
| 6 | 56504289 | Saving the Data Quality Report | 18 |
| 6 | 56504303 | Wiring up Data Quality Report | 47 |
| 6 | 56504309 | Creating Helper Methods for Data Dictionary | 41 |
| 6 | 56504313 | Creating Data Dictionary | 47 |
| 6 | 56504315 | Wiring Up Data Dictionary with Main file | 37 |
| 6 | 56504319 | Building Processing Summary | 51 |
| 6 | 56504325 | Wiring up Processing Summary with Main | 60 |
| 7 | 56513565 | Introduction | 20 |
| 7 | 56513579 | Creating Document Tools Helper Methods | 80 |
| 7 | 56513585 | Creating Document Methods for AI Agent | 95 |
| 7 | 56513593 | Creating Query Operators and Filters | 143 |
| 7 | 56513595 | Creating Query Claim Dataset & Ask Documents | 33 |
| 7 | 56513601 | Creating a Simple AI Agent | 61 |
| 7 | 56513605 | Print & Saving Agent Responses | 45 |
| 7 | 56513607 | Building LLM AI Agent | 50 |
| 7 | 56513609 | Running a Rule Based AI Agent Flow | 45 |
| 7 | 56513611 | Fixing Rule Based AI Agent | 26 |
| 7 | 56513613 | Running LLM Agent | 67 |
| 8 | 56513615 | Introduction | 13 |
| 8 | 56519569 | Importing Required Libraries & Methods | 30 |
| 8 | 56519577 | Creating Api Schema | 55 |
| 8 | 56519581 | Creating Fast API methods & Middleware | 63 |
| 8 | 56519585 | Creating API Methods - 1st Part | 85 |
| 8 | 56519587 | Creating API Methods - 2nd Part | 89 |
| 8 | 56519589 | Running the Fast Api | 16 |
| 8 | 56519591 | Setting Up React UI | 52 |
| 8 | 56519597 | React App Demo | 27 |
| 9 | 56537367 | Bonus Lecture | 22 |


