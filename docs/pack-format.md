# 字幕來源與課程套件格式 v1

來源repo根目錄提供UTF-8 catalog.json；管理頁可輸入owner/repo或HTTPS GitHub repo首頁網址，ref預設HEAD。每門課一個runtime ZIP，提供獨立version與不可變Release tag。套件ZIP不要提交Git，放在Release assets。

```json
{"schemaVersion":1,"title":"示範字幕來源","courses":[{"courseId":"101","slug":"sample-course","title":"示範課程","language":"zh-Hant","version":"1.0.0","counts":{"videos":1,"articles":0,"cues":1},"package":{"url":"https://github.com/owner/repo/releases/download/course-101-v1.0.0/course-101-zh-Hant-v1.0.0.zip","sha256":"<完整ZIP的64字小寫SHA256>","bytes":1234}}]}
```

套件下載網址須來自同repo的HTTPS GitHub Release ZIP。下載結果必須與catalog的SHA256、bytes、courseId、slug、language、version與counts相符。

## runtime ZIP

```text
pack.json
lectures/201.json
README.md             # 可選
```

pack.json例（SHA與bytes需實際計算，非占位字串）：

```json
{"schemaVersion":1,"packId":"udemy:101:zh-Hant","version":"1.0.0","course":{"courseId":"101","slug":"sample-course","title":"示範課程","language":"zh-Hant","sourceLanguage":"en"},"counts":{"videos":1,"articles":0,"cues":1},"lectures":[{"lectureId":"201","title":"示範講座","section":1,"status":"complete","path":"lectures/201.json","sha256":"<此JSON原始bytes的SHA256>","cueCount":1}]}
```

lectures/201.json：

```json
{"courseId":"101","lectureId":"201","title":"示範講座","language":"zh-Hant","sourceLanguage":"en","translator":"Codex","status":"complete","cues":[{"start":1,"end":3,"en":"Example sentence.","zh":"示範句子。"}]}
```

ID均為正整數字串，slug允許小寫字母、數字、連字號及底線；時間單位秒，start>=0、end>start，按start遞增，可重疊。原有sourceHash若存在則原樣保留，早期資料沒有則不補造。文字不得有不可見控制字元。文章status=article，只列metadata、不含path/hash/cues；角色扮演等其他活動可在來源說明另記，不偽造影片字幕。

只接受ZIP method0或8、UTF-8 JSON；拒絕危險路徑、重複檔名、未列入manifest的lecture、CRC／hash／counts／課程對應錯誤。完整限制以extension/lib/pack.js的PACK_LIMITS為準。

## 更新

同來源、packId與version的內容不可變。更新時提升version，更新manifest各檔SHA與counts，建立新Release tag／資產，再更新catalog。下載驗證失敗或交易失敗不取代已啟用版本。每個分類repo的tools/package-course.mjs與tools/verify.mjs可獨立重建／驗證，不依賴外掛repo的歷史字幕目錄。

SHA256是資料完整性檢查；不是來源身分或著作權證明。字幕以資料處理，不能包含需要外掛下載執行的JavaScript或WASM。

JSON Schema參考：schemas/pack.schema.json與schemas/catalog.schema.json。跨欄位唯一性、課程對應、archive／SHA與時間軸由實際匯入器驗證。
