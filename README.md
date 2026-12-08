# Udemy 本機繁中字幕外掛

版本2.0.0。從指定的公開GitHub字幕repo下載課程，或匯入逐課ZIP，安裝到Chrome本機字幕庫，再依影片時間顯示中英雙語字幕。

外掛更新與字幕更新分開。此repo維護外掛、套件格式與測試；課程字幕由下列獨立repo維護。

## 安裝與使用

1. 從本repo的[Releases](https://github.com/weber87na/udemy-translater2/releases/tag/v2.0.0)下載外掛ZIP並解壓縮。
2. 開啟`chrome://extensions`、開發人員模式，載入含`manifest.json`的`extension`資料夾。已有外掛時，更新原資料夾並重新載入，可保留播放器偏好。
3. 點外掛圖示開啟「字幕管理」。選內建分類來源，或輸入`owner/repo`、GitHub repo網址；預設來源分支為HEAD，也可填分支／tag。
4. 勾選需要的課程，按「下載勾選課程」。也可自行到字幕repo的Release下載該課runtime ZIP，透過「選取字幕ZIP」匯入。VTT ZIP供一般播放器使用。
5. 開啟Udemy課程影片。字幕庫更新後播放器會重新讀取；亦可重新整理課程頁。

2.0首次使用請安裝需要的字幕包。匯入／下載時保留管理頁，完成後字幕可從本機讀取，無需再次連線字幕repo。這不會下載Udemy影片，也不改變影片本身的連線需求。

## 字幕來源

| 分類 | Repo |
|---|---|
| AI／LLM／Agent | [udemy-subs-ai](https://github.com/weber87na/udemy-subs-ai) |
| 機器學習／資料科學／數學 | [udemy-subs-ml-datascience](https://github.com/weber87na/udemy-subs-ml-datascience) |
| Python後端／API | [udemy-subs-python-backend](https://github.com/weber87na/udemy-subs-python-backend) |
| .NET／C# | [udemy-subs-dotnet](https://github.com/weber87na/udemy-subs-dotnet) |
| 前端／Web | [udemy-subs-web](https://github.com/weber87na/udemy-subs-web) |
| 工業控制／OT | [udemy-subs-industrial-ot](https://github.com/weber87na/udemy-subs-industrial-ot) |
| 資安／逆向 | [udemy-subs-security](https://github.com/weber87na/udemy-subs-security) |
| C／Linux／系統工具 | [udemy-subs-systems](https://github.com/weber87na/udemy-subs-systems) |
| 資料庫／GIS | [udemy-subs-data-gis](https://github.com/weber87na/udemy-subs-data-gis) |
| 遊戲／3D | [udemy-subs-game-3d](https://github.com/weber87na/udemy-subs-game-3d) |

其他人的公開repo只要符合[字幕包格式](docs/pack-format.md)，也能加入，不限定此帳號。課程按需下載，不需要clone整個字幕repo。

## 管理字幕

- 查看來源、課程、版本與下載包大小；檢查來源更新後選擇新版本安裝。
- 多來源同課程時，明確按「啟用此版本」切換；不讓新來源暗中覆蓋現用字幕。
- 停用／開啟、回復先前版本、移除某版本；其他課程保持不變。
- 匯出原字幕包或繁中VTT ZIP。請保留下載的ZIP作備份，換Chrome設定檔或外掛ID時可重新匯入。

播放器保留雙語、字級、位置、時間差、快轉與變速同步。未安裝、缺字幕、文章單元或資料錯誤時保留Udemy原字幕。

## 儲存與權限

字幕與版本資料放在外掛origin的IndexedDB，偏好設定放在chrome.storage.local。使用storage/unlimitedStorage；GitHub相關host permissions供公開目錄及Release下載。只下載資料，全部程式碼與ZIP解析程式庫隨外掛提供，不執行字幕repo中的腳本。字幕套件通過格式、大小、CRC、SHA256、課程／講座、句數與時間軸檢查後才原子啟用，失敗保留既有資料。

目前支援公開GitHub來源。單個runtime ZIP上限64MiB；實體字幕資料夾的持續掛載不屬於此版本，匯入資料會保存到本機字幕庫。

## 開發與驗證

Node.js22以上（CI使用24）。執行`node --test tests/*.test.mjs`，無需npm install；ZIP程式庫及測試用IndexedDB實作已附來源與授權。

[瀏覽器測試說明](docs/testing.md)涵蓋隔離Chrome安裝、真實IndexedDB、管理頁與播放器fixture，並區分真實Udemy影片測試。

產生純外掛ZIP：`node scripts/package-extension.mjs --out <新的ZIP路徑>`。

[第三方程式庫](THIRD_PARTY_NOTICES.md) · [2.0遷移說明](docs/migration-v2.md) · [2.0驗證紀錄](docs/validation-v2.md)
