# Project Memory

## Decisions

- 先完成臉部追蹤資料層，再接入 VTuber 角色渲染層。
- 使用 MediaPipe Face Landmarker 1.2.3；攝影機影像在瀏覽器本機處理。
- 第一階段輸出眼睛、虹膜、嘴唇、嘴巴開合與頭部旋轉資料。
- MediaPipe CDN 必須使用 npm 上存在的版本；原先不存在的 0.10.22 會讓整個 module 載入失敗。

## Verification

- `node --check app.js` 已通過。
- 本機頁面載入與介面已確認；實際攝影機追蹤需要在有可用攝影機和權限的瀏覽器中驗證。
- 2026-12-01 電腦 Chrome 實測偵測到 2 個鏡頭；POCO X6 5G 虛擬鏡頭可取得串流但輸出黑畫面，已加入鏡頭列舉、選擇與黑畫面自動切換。
