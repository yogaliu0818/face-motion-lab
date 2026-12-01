const video = document.querySelector("#camera");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const stage = document.querySelector("#stage");
const startButton = document.querySelector("#startButton");
const stopButton = document.querySelector("#stopButton");
const mirrorToggle = document.querySelector("#mirrorToggle");
const stageMessage = document.querySelector("#stageMessage");
const statusPill = document.querySelector("#statusPill");
const faceState = document.querySelector("#faceState");
const gazeValue = document.querySelector("#gazeValue");
const mouthValue = document.querySelector("#mouthValue");
const headValue = document.querySelector("#headValue");
const fpsValue = document.querySelector("#fpsValue");
const jsonOutput = document.querySelector("#jsonOutput");
const cameraInfo = document.querySelector("#cameraInfo");
const cameraSelect = document.querySelector("#cameraSelect");

const LEFT_EYE = [33, 133, 159, 145, 160, 144, 158, 153];
const RIGHT_EYE = [362, 263, 386, 374, 385, 380, 387, 373];
const MOUTH = [61, 185, 40, 39, 37, 0, 267, 269, 270, 291];
const LEFT_IRIS = [474, 475, 476, 477];
const RIGHT_IRIS = [469, 470, 471, 472];

let landmarker;
let FaceLandmarker;
let FilesetResolver;
let modelPromise;
let stream;
let animationId;
let lastVideoTime = -1;
let lastFrameAt = performance.now();
let smooth = null;
let displayMetrics = { width: 1, height: 1, videoWidth: 1, videoHeight: 1, scale: 1, offsetX: 0, offsetY: 0 };

const averagePoint = (landmarks, indices) => indices.reduce((sum, index) => ({ x: sum.x + landmarks[index].x / indices.length, y: sum.y + landmarks[index].y / indices.length }), { x: 0, y: 0 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, amount) => a + (b - a) * amount;

function resizeCanvas() {
  const rect = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const videoWidth = video.videoWidth || 16;
  const videoHeight = video.videoHeight || 9;
  const scale = Math.max(rect.width / videoWidth, rect.height / videoHeight);
  displayMetrics = {
    width: rect.width,
    height: rect.height,
    videoWidth,
    videoHeight,
    scale,
    offsetX: (rect.width - videoWidth * scale) / 2,
    offsetY: (rect.height - videoHeight * scale) / 2,
  };
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  canvas.style.width = `${rect.width}px`;
  canvas.style.height = `${rect.height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function toPixel(point) {
  const m = displayMetrics;
  let x = point.x * m.videoWidth * m.scale + m.offsetX;
  const y = point.y * m.videoHeight * m.scale + m.offsetY;
  if (mirrorToggle.checked) x = m.width - x;
  return { x, y };
}

function drawPolyline(landmarks, indices, color, width = 2) {
  ctx.beginPath();
  indices.forEach((index, position) => {
    const point = toPixel(landmarks[index]);
    position ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function drawMarker(point, color = "#82b5ff") {
  const p = toPixel(point);
  ctx.beginPath();
  ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,.95)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 22;
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawMouthTrackingLine(landmarks) {
  const left = toPixel(landmarks[61]);
  const right = toPixel(landmarks[291]);
  const top = toPixel(landmarks[13]);
  const bottom = toPixel(landmarks[14]);
  const centerY = (top.y + bottom.y) / 2;
  ctx.beginPath();
  ctx.moveTo(left.x, centerY);
  ctx.lineTo(right.x, centerY);
  ctx.strokeStyle = "#ff4fa3";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.shadowColor = "#ff4fa3";
  ctx.shadowBlur = 18;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(left.x, centerY, 4, 0, Math.PI * 2);
  ctx.arc(right.x, centerY, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#ffd2e9";
  ctx.fill();
}

function smoothPoint(point) {
  if (!smooth) smooth = point;
  smooth = { x: lerp(smooth.x, point.x, .42), y: lerp(smooth.y, point.y, .42) };
  return smooth;
}

function getGaze(landmarks, eye, iris) {
  const left = landmarks[eye[0]];
  const right = landmarks[eye[1]];
  const top = landmarks[eye[2]];
  const bottom = landmarks[eye[3]];
  const irisPoint = averagePoint(landmarks, iris);
  const horizontal = (irisPoint.x - left.x) / Math.max(distance(left, right), .001);
  const vertical = (irisPoint.y - top.y) / Math.max(distance(top, bottom), .001);
  return { point: irisPoint, x: clamp((horizontal - .5) * 2, -1, 1), y: clamp((vertical - .5) * 2, -1, 1) };
}

function labelGaze(left, right) {
  const x = (left.x + right.x) / 2;
  const y = (left.y + right.y) / 2;
  if (Math.abs(x) > .24) return x < 0 ? "看左" : "看右";
  if (Math.abs(y) > .24) return y < 0 ? "看上" : "看下";
  return "正前方";
}

function updatePanel(data) {
  const gaze = labelGaze(data.leftIris, data.rightIris);
  faceState.textContent = "已鎖定 1 張臉";
  gazeValue.textContent = gaze;
  mouthValue.textContent = `${Math.round(data.mouthOpen * 100)}%`;
  headValue.textContent = `左右 ${Math.round(data.headYaw * 100)}%`;
  jsonOutput.textContent = JSON.stringify({
    leftIris: { x: Number(data.leftIris.x.toFixed(3)), y: Number(data.leftIris.y.toFixed(3)) },
    rightIris: { x: Number(data.rightIris.x.toFixed(3)), y: Number(data.rightIris.y.toFixed(3)) },
    mouthOpen: Number(data.mouthOpen.toFixed(3)),
    headYaw: Number(data.headYaw.toFixed(3)),
  }, null, 2);
}

function render(result) {
  ctx.clearRect(0, 0, displayMetrics.width, displayMetrics.height);
  const landmarks = result.faceLandmarks?.[0];
  if (!landmarks) {
    faceState.textContent = "找不到臉";
    gazeValue.textContent = "等待中";
    return;
  }

  const leftGaze = getGaze(landmarks, LEFT_EYE, LEFT_IRIS);
  const rightGaze = getGaze(landmarks, RIGHT_EYE, RIGHT_IRIS);
  const mouthOpen = clamp(distance(landmarks[13], landmarks[14]) / Math.max(distance(landmarks[61], landmarks[291]), .001) * 2.2, 0, 1);
  const headYaw = clamp((landmarks[1].x - .5) * 2, -1, 1);
  const leftIris = smoothPoint(leftGaze.point);
  const rightIris = { x: lerp(leftIris.x, rightGaze.point.x, .8), y: lerp(leftIris.y, rightGaze.point.y, .8) };

  drawPolyline(landmarks, LEFT_EYE, "#82b5ff", 2);
  drawPolyline(landmarks, RIGHT_EYE, "#82b5ff", 2);
  drawPolyline(landmarks, MOUTH, "rgba(255,130,184,.7)", 2);
  drawMouthTrackingLine(landmarks);
  drawMarker(leftIris);
  drawMarker(rightIris);

  updatePanel({ leftIris: leftGaze, rightIris: rightGaze, mouthOpen, headYaw });
}

async function loadModel() {
  if (landmarker) return landmarker;
  if (modelPromise) return modelPromise;
  statusPill.textContent = "正在載入模型…";
  // 預先載入與按鈕啟動共用同一個 Promise，避免重複下載和初始化模型。
  modelPromise = (async () => {
    const visionModule = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/+esm");
    ({ FaceLandmarker, FilesetResolver } = visionModule);
    const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm");
    landmarker = await FaceLandmarker.createFromOptions(vision, {
      // CPU 在手機瀏覽器上比 GPU delegate 穩定，避免有 FPS 但模型拿不到可辨識畫面。
      baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate: "CPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: false,
      minFaceDetectionConfidence: .35,
      minFacePresenceConfidence: .35,
      minTrackingConfidence: .35,
    });
    statusPill.textContent = "模型已就緒";
    return landmarker;
  })();
  try {
    return await modelPromise;
  } catch (error) {
    modelPromise = null;
    throw error;
  }
}

function requestCameraWithTimeout(constraints, timeoutMs = 6000) {
  const request = navigator.mediaDevices.getUserMedia(constraints);
  let timedOut = false;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      timedOut = true;
      reject(new Error("鏡頭串流沒有回應，請確認鏡頭沒有被其他程式佔用"));
    }, timeoutMs);
  });
  // 只有真的逾時後才關閉晚到的串流；不能在正常成功時提前 stop 掉它。
  request.then((lateStream) => {
    window.clearTimeout(timer);
    if (timedOut) lateStream.getTracks().forEach((track) => track.stop());
  }).catch(() => window.clearTimeout(timer));
  return Promise.race([request, timeout]);
}

async function openCamera() {
  if (cameraSelect.value) {
    return requestCameraWithTimeout({ video: { deviceId: { exact: cameraSelect.value } }, audio: false });
  }
  try {
    return await requestCameraWithTimeout({
      video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (error) {
    // 部分手機不接受理想解析度或 facingMode，退回最基本的攝影機請求。
    if (error.name !== "OverconstrainedError") throw error;
    return requestCameraWithTimeout({ video: true, audio: false });
  }
}

async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices.filter((device) => device.kind === "videoinput");
  const current = cameraSelect.value;
  cameraSelect.replaceChildren(new Option("自動選擇可用鏡頭", ""));
  cameras.forEach((device, index) => {
    cameraSelect.append(new Option(device.label || `鏡頭 ${index + 1}`, device.deviceId));
  });
  if ([...cameraSelect.options].some((option) => option.value === current)) cameraSelect.value = current;
  return cameras;
}

async function attachAndValidate(nextStream) {
  stream = nextStream;
  video.srcObject = stream;
  await video.play();
  await waitForVideoFrame();

  // 某些虛擬鏡頭會成功回傳串流，但實際畫面全黑；等幾幀確認後才換來源。
  const probe = document.createElement("canvas");
  probe.width = 8;
  probe.height = 8;
  const probeContext = probe.getContext("2d", { willReadFrequently: true });
  const startedAt = performance.now();
  let visibleFrame = false;
  while (performance.now() - startedAt < 2500) {
    probeContext.drawImage(video, 0, 0, 8, 8);
    const pixels = probeContext.getImageData(0, 0, 8, 8).data;
    const average = pixels.reduce((sum, value, index) => sum + (index % 4 === 3 ? 0 : value), 0) / (8 * 8 * 3);
    if (average >= 2) {
      visibleFrame = true;
      break;
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  if (!visibleFrame) throw new Error("目前鏡頭只輸出黑畫面");
  resizeCanvas();
  cameraInfo.textContent = `相機 ${video.videoWidth} × ${video.videoHeight}`;
}

async function acquireCamera() {
  try {
    await attachAndValidate(await openCamera());
    await listCameras();
    return;
  } catch (firstError) {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    const cameras = await listCameras();
    for (const camera of cameras) {
      if (!camera.deviceId || camera.deviceId === cameraSelect.value) continue;
      try {
        cameraSelect.value = camera.deviceId;
        await attachAndValidate(await openCamera());
        return;
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        stream = null;
        video.srcObject = null;
      }
    }
    cameraSelect.value = "";
    throw firstError;
  }
}

async function start() {
  startButton.disabled = true;
  statusPill.textContent = "正在啟動…";
  stageMessage.hidden = false;
  stageMessage.innerHTML = "<strong>正在啟動攝影機</strong><span>模型會在背景準備</span>";
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("此瀏覽器不支援攝影機存取");
    await acquireCamera();
    stageMessage.hidden = true;
    statusPill.textContent = "攝影機已啟動 · 模型準備中";
    await loadModel();
    stopButton.disabled = false;
    statusPill.textContent = "追蹤中";
    predict();
  } catch (error) {
    statusPill.textContent = "啟動失敗";
    stageMessage.hidden = false;
    const reason = error.name === "NotAllowedError"
      ? "請允許瀏覽器使用攝影機"
      : error.message || "請確認網路、模型 CDN 與攝影機權限";
    stageMessage.innerHTML = `<strong>啟動失敗</strong><span>${reason}</span>`;
    startButton.disabled = false;
  }
}

function predict() {
  if (!stream || video.readyState < 2 || video.videoWidth < 2 || video.videoHeight < 2) {
    animationId = requestAnimationFrame(predict);
    return;
  }
  if (video.currentTime !== lastVideoTime) {
    const result = landmarker.detectForVideo(video, performance.now());
    render(result);
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const fps = 1000 / Math.max(now - lastFrameAt, 1);
    fpsValue.textContent = `${Math.round(fps)} FPS`;
    lastFrameAt = now;
  }
  animationId = requestAnimationFrame(predict);
}

function waitForVideoFrame(timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    const check = () => {
      if (video.readyState >= 2 && video.videoWidth > 1 && video.videoHeight > 1) return resolve();
      if (performance.now() - startedAt > timeoutMs) return reject(new Error("攝影機已允許，但沒有取得有效影像尺寸"));
      requestAnimationFrame(check);
    };
    check();
  });
}

function stop() {
  if (animationId) cancelAnimationFrame(animationId);
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  ctx.clearRect(0, 0, displayMetrics.width, displayMetrics.height);
  stageMessage.hidden = false;
  stageMessage.innerHTML = "<strong>啟動鏡頭以開始追蹤</strong><span>影像不會離開這個瀏覽器分頁</span>";
  stopButton.disabled = true;
  startButton.disabled = false;
  statusPill.textContent = "模型已就緒";
  faceState.textContent = "等待中";
  gazeValue.textContent = "等待中";
  fpsValue.textContent = "-- FPS";
  cameraInfo.textContent = "相機尚未連線";
}

mirrorToggle.addEventListener("change", () => {
  const transform = mirrorToggle.checked ? "scaleX(-1)" : "none";
  video.style.transform = transform;
});
video.addEventListener("loadedmetadata", resizeCanvas);
window.addEventListener("resize", resizeCanvas);
resizeCanvas();
// 使用者看到頁面時就開始準備模型，按下按鈕時通常只需等待攝影機權限。
loadModel().catch(() => {});
startButton.addEventListener("click", start);
stopButton.addEventListener("click", stop);
cameraSelect.addEventListener("change", () => {
  if (stream) {
    stop();
    start();
  }
});
