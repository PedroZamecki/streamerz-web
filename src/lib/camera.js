// The visitor's own camera, only after they ask for it. The picture stays on this page: it is shown, never sent.

const HD_CONSTRAINTS = {
  video: {
    width: { ideal: 1280, min: 640 },
    height: { ideal: 720, min: 360 },
    frameRate: { ideal: 30 },
    facingMode: "user",
  },
  audio: false,
};

const BASIC_CONSTRAINTS = { video: { facingMode: "user" }, audio: false };

const ERROR_MESSAGES = {
  en: {
    denied: "Camera access was blocked. Allow it in your browser and try again.",
    missing: "No camera was found on this device.",
    busy: "Your camera is already in use by another app.",
    unsupported: "This browser does not support camera access here.",
    unknown: "Could not open your camera. Check permissions and try again.",
  },
  pt: {
    denied: "O acesso à câmera foi bloqueado. Libere no navegador e tente de novo.",
    missing: "Nenhuma câmera foi encontrada neste dispositivo.",
    busy: "Sua câmera já está em uso por outro aplicativo.",
    unsupported: "Este navegador não oferece acesso à câmera aqui.",
    unknown: "Não foi possível abrir sua câmera. Verifique as permissões e tente de novo.",
  },
};

let opening = null;
let activeStream = null;

export const cameraVideo = () => opening;
export const cameraStream = () => activeStream;

export function classifyCameraError(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "missing";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
  if (name === "UnsupportedError") return "unsupported";
  return "unknown";
}

export function cameraErrorMessage(error, lang = typeof document !== "undefined" ? document.documentElement.lang : "en") {
  const key = classifyCameraError(error);
  const pack = lang?.startsWith("pt") ? ERROR_MESSAGES.pt : ERROR_MESSAGES.en;
  return pack[key] ?? pack.unknown;
}

async function acquireStream() {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices || typeof devices.getUserMedia !== "function") {
    const err = new Error("getUserMedia unavailable");
    err.name = "UnsupportedError";
    throw err;
  }
  try {
    return await devices.getUserMedia(HD_CONSTRAINTS);
  } catch (err) {
    if (err?.name === "OverconstrainedError" || err?.name === "TypeError") {
      try {
        return await devices.getUserMedia(BASIC_CONSTRAINTS);
      } catch (err2) {
        if (err2?.name === "OverconstrainedError" || err2?.name === "TypeError") {
          return await devices.getUserMedia({ video: true, audio: false });
        }
        throw err2;
      }
    }
    throw err;
  }
}

export function openCamera() {
  opening ??= (async () => {
    const stream = await acquireStream();
    activeStream = stream;
    const video = document.createElement("video");
    video.muted = video.playsInline = video.autoplay = true;
    video.srcObject = stream;
    // Unplugged, or stopped from the browser's own button.
    stream.getVideoTracks()[0]?.addEventListener("ended", closeCamera);
    await video.play();
    return video;
  })();
  opening.catch(() => {
    opening = null;
    activeStream = null;
  });
  return opening;
}

/** Creates a mirrored, cover-framed <video> sharing the active stream. */
export function attachCameraVideo(container, stream = activeStream) {
  if (!container || !stream) return null;
  for (const old of container.querySelectorAll("video[data-live-camera]")) old.remove();
  const copy = document.createElement("video");
  copy.dataset.liveCamera = "";
  copy.muted = copy.playsInline = copy.autoplay = true;
  copy.srcObject = stream;
  container.append(copy);
  copy.play?.().catch(() => {});
  return copy;
}

export async function closeCamera() {
  const current = opening;
  const stream = activeStream;
  opening = null;
  activeStream = null;
  const video = await current?.catch(() => null);
  const tracks = video?.srcObject?.getTracks?.() ?? stream?.getTracks?.() ?? [];
  for (const track of tracks) track.stop();
  if (typeof dispatchEvent === "function") dispatchEvent(new Event("camera:closed"));
}

if (typeof addEventListener === "function") {
  addEventListener("pagehide", () => { if (opening || activeStream) closeCamera(); });
}
