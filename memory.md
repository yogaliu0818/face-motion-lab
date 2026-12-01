# Project Memory

## Decisions

- 先完成臉部追蹤資料層，再接入 VTuber 角色渲染層。
- 使用 MediaPipe Face Landmarker；攝影機影像在瀏覽器本機處理。
- 第一階段輸出眼睛、虹膜、嘴唇、嘴巴開合與頭部旋轉資料。

## Verification

- `node --check app.js` 已通過。
- 本機頁面載入與介面已確認；實際攝影機追蹤需要在有可用攝影機和權限的瀏覽器中驗證。
