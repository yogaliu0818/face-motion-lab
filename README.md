# Face Motion Lab

以 MediaPipe Face Landmarker 製作的瀏覽器臉部動作追蹤原型。

## 功能

- 眼睛與嘴唇關鍵點追蹤
- 虹膜位置與視線方向估算
- 嘴巴開合、頭部左右旋轉數值
- Canvas 標記與 VTuber parameters JSON 預覽
- 影像只在瀏覽器本機分析，不上傳攝影機畫面

## 本機啟動

```powershell
python -m http.server 4173
```

開啟 `http://127.0.0.1:4173/`。攝影機權限通常需要 `localhost` 或 HTTPS。

## 技術限制

目前是追蹤資料層，尚未接入 Live2D、VRM 或 PNG 分層角色。虹膜方向是以虹膜相對於眼睛邊界的位置估算，不等同於專業眼動儀。
