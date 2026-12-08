# 從1.0.47遷移到2.0

2.0將播放程式與字幕分離。現有66課已依10分類搬出，6650影片、608544句、321文章項目；每課獨立runtime／VTT Release ZIP。外掛升級與字幕更新各自進行。

現行主分支移除extension/data、subtitles、完整課程清單與舊資料整理腳本，保留純外掛與小型合成測試。Git歷史完整保留，沒有filter-repo、force push或清除舊提交；因此完整clone的歷史容量不會因刪除目前檔案立即消失。安裝外掛可直接下載2.0 Release的純外掛ZIP。

原有播放器appearance設定保留；首次使用2.0請在字幕管理選擇課程下載或匯入新runtime包。字幕保存在同一Chrome設定檔、同一外掛origin的IndexedDB，之後正常更新外掛不需重新搬字幕。換設定檔、重新安裝或更換外掛ID時可從原ZIP匯入。

## 字幕搬移核對

6649份講座JSON位元組完全保留。Oracle SQL Developer（609956）的一份講座18020197原有兩處中文路徑將``誤存成ASCII8退格，已窄修為字面上的`in`，讓新匯入器維持控制字元驗證。只有cue23／24的兩個zh字串有此修正，英文、sourceHash、時間軸、其他字串與影片／句數不變；原SHA與新SHA及理由保存在該課的corrections.json，完整舊資料仍可由歷史提交取得。

40份既有校譯註記與原audit紀錄一起移到字幕repo；沒有把自動提示誤稱為未處理錯誤，請搭配各課review理解。
