// The visitor's own camera, only after they ask for it. The picture stays on this page: it is drawn, never sent.
let opening;

export const cameraVideo = () => opening;

export function openCamera() {
  opening ??= (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" } });
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    video.srcObject = stream;
    // Unplugged, or stopped from the browser's own button.
    stream.getVideoTracks()[0].addEventListener("ended", closeCamera);
    await video.play();
    return video;
  })();
  opening.catch(() => { opening = null; });
  return opening;
}

export async function closeCamera() {
  const video = await opening?.catch(() => null);
  opening = null;
  for (const track of video?.srcObject?.getTracks() ?? []) track.stop();
  dispatchEvent(new Event("camera:closed"));
}
