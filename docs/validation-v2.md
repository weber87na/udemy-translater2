# 2.0 驗證紀錄

2026-12-08，搬移來源提交 `dbf8b1727907a5746f751c067a5204f77a741ccc`。

`node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=test-artifacts/unit.xml tests/*.test.mjs` 完成並回傳 0：Node 報告 96 項通過，無失敗或略過。JUnit 包含 91 個 leaf testcase 與 5 個 subtest group。

| Requirement | Evidence |
|---|---|
| 分類搬移與原始資料核對 | `builder partitions courses and preserves original lecture bytes in source and runtime archives`；實際搬移核對 66 課、6650 影片、608544 句與 321 文章項目 |
| 字幕 repo 可獨立維護與打包 | `category course packager reproduces original release archives without the legacy corpus`；十個分類各自執行驗證成功 |
| 指定 repo 並按課下載 | `repository downloads only the selected course and verifies checksum identity and progress` |
| ZIP 匯入、更新失敗保護與回復 | `manager ZIP import update failure and rollback use the persistent pack store` |
| 本機保存 | `store persists installed ZIP and lecture data across database connections` |
| 播放器切換課程與時間同步 | `player ignores stale rejections after a new course has loaded`、`player timing preserves overlap boundaries gaps and backwards seeking` |
| 純外掛打包 | `extension release contains executable runtime and instructions without course data` |

6650 份講座 JSON 中，6649 份與舊資料位元組一致；另外一份僅修正兩個既有中文路徑的退格字元，詳見[遷移說明](migration-v2.md)與該課 corrections.json。`readonly verification rejects English changes hidden behind an approved Chinese correction` 另外確認此例外不能掩蓋英文內容變更。每課 runtime 與 VTT ZIP 的時間軸、句數及 SHA-256 已核對，所有 66 個真實 runtime 包皆通過正式匯入解析器。

隔離的實際 Chrome MV3 測試包含真實 IndexedDB、管理頁操作、ZIP 匯入與重啟保存。一般 smoke 為 7 項；增加 `--live-repo weber87na/udemy-subs-dotnet --live-course 7213755` 後共 8 項，包含 `chrome downloads and validates the published GitHub course release`，已透過真正公開的 GitHub catalog／Release 下載並安裝 Copilot 課程字幕。

播放測試使用本機媒體與 Udemy 網址 fixture；本紀錄不代表已測試登入後的真實 Udemy 影片。瀏覽器完整報告與 JUnit 為本機 test-artifacts 診斷資料，不混入外掛 ZIP。重跑方式見[測試說明](testing.md)。

外掛 2.0.0 ZIP 共 51939 bytes，包含 13 個執行資源及兩份說明／授權文件，無完整課程字幕。SHA-256：`305c839dbaa140e14b70418e3f1c9e05be6008d92a696835bf610bf98484e246`。
