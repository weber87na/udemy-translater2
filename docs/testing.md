# 測試

`node --test tests/*.test.mjs`執行合成套件、ZIP檢查、IndexedDB、repo transport、manager/controller、播放器與訊息來源、資料匯出工具及純外掛包裝測試。測試案例使用合成字幕，不依賴實際課程庫。

`node scripts/browser-smoke.mjs`執行隔離headless Chrome的真實MV3載入與IndexedDB／管理頁／播放器fixture測試。需要自行安裝官方Chrome及puppeteer-core；以CHROME_PATH指定瀏覽器、PUPPETEER_MODULE指定已安裝模組的路徑（或使用可解析的puppeteer-core）。測試使用新臨時profile，不操作日常Chrome，也不修改Windows ACL。

範例PowerShell：

```powershell
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:PUPPETEER_MODULE = '<你的puppeteer-core安裝路徑>'
node scripts/browser-smoke.mjs
```

一般browser smoke對repo使用可控HTTP fixture，驗證單選下載與錯誤流程。發佈後可加`--live-repo weber87na/udemy-subs-dotnet --live-course 7213755`驗證真實GitHub catalog／Release下載與雜湊。

測試涵蓋真實Chrome外掛、檔案匯入、IndexedDB與重啟持久，但播放器使用本機生成的媒體及Udemy網址fixture，不能稱為真實Udemy影片或登入／DRM播放測試。報告寫test-artifacts，不提交Git。

第三方ZIP與IndexedDB測試程式庫的來源、版本、SHA完整性與授權已保留。CI執行Node測試；本機瀏覽器實測另列，不能用Node fixture冒充。
