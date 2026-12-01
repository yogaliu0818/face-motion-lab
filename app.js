const video = document.querySelector("#camera");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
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

const LEFT_EYE = [33, 133, 159, 145, 160, 144, 158, 153];
const RIGHT_EYE = [362, 263, 386, 374, 385, 380, 387, 373];
const MOUTH = [61, 185, 40, 39, 37, 0, 267, 269, 270, 291];
const LEFT_IRIS = [474, 475, 476, 477];
const RIGHT_IRIS = [469, 470, 471, 472];

let landmarker;
let FaceLandmarker;
let FilesetResolver;
let stream;
let animationId;
let lastVideoTime = -1;
let lastFrameAt = performance.now();
let smooth = null;

const averagePoint = (landmarks, indices) => indices.reduce((sum, index) => ({ x: sum.x + landmarks[index].x / indices.length, y: sum.y + landmarks[index].y / indices.length }), { x: 0, y: 0 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, amount) => a + (b - a) * amount;

function toPixel(point) {
  return { x: point.x * canvas.width, y: point.y * canvas.height };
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
  ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fill();
  ctx.shadowBlur = 0;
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
  ctx.clearRect(0, 0, canvas.width, canvas.height);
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
  drawPolyline(landmarks, MOUTH, "#ff82b8", 3);
  drawMarker(leftIris);
  drawMarker(rightIris);

  updatePanel({ leftIris: leftGaze, rightIris: rightGaze, mouthOpen, headYaw });
}

async function loadModel() {
  statusPill.textContent = "正在載入模型…";
  // 動態載入讓 CDN 或模型錯誤能被 catch，按鈕不會因 module 載入失敗而失去反應。
  const visionModule = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/+esm");
  ({ FaceLandmarker, FilesetResolver } = visionModule);
  const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm");
  landmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: false,
    minFaceDetectionConfidence: .6,
    minFacePresenceConfidence: .6,
    minTrackingConfidence: .6,
  });
  statusPill.textContent = "模型已就緒";
}

async function start() {
  startButton.disabled = true;
  statusPill.textContent = "正在啟動…";
  stageMessage.hidden = false;
  stageMessage.innerHTML = "<strong>正在啟動臉部追蹤</strong><span>正在載入模型與等待攝影機</span>";
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("此瀏覽器不支援攝影機存取");
    if (!landmarker) await loadModel();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    stageMessage.hidden = true;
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
  if (!stream || video.readyState < 2) return;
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

function stop() {
  if (animationId) cancelAnimationFrame(animationId);
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  stageMessage.hidden = false;
  stageMessage.innerHTML = "<strong>啟動鏡頭以開始追蹤</strong><span>影像不會離開這個瀏覽器分頁</span>";
  stopButton.disabled = true;
  startButton.disabled = false;
  statusPill.textContent = "模型已就緒";
  faceState.textContent = "等待中";
  gazeValue.textContent = "等待中";
  fpsValue.textContent = "-- FPS";
}

mirrorToggle.addEventListener("change", () => {
  const transform = mirrorToggle.checked ? "scaleX(-1)" : "none";
  video.style.transform = transform;
  canvas.style.transform = transform;
});
startButton.addEventListener("click", start);
stopButton.addEventListener("click", stop);
