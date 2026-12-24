/** Opens the camera, and explains in plain words why it could not be opened. */

export class CameraError extends Error {}

const REASONS: Record<string, string> = {
  NotAllowedError:
    "Camera access is blocked. Allow the camera for this site in your browser settings, then try again.",
  NotFoundError: "No camera was found. Connect one, then try again.",
  NotReadableError: "The camera is being used by another app. Close that app, then try again.",
};

export async function openCamera(): Promise<MediaStream> {
  // Browsers hide the camera completely on pages that are not HTTPS or localhost.
  if (!("mediaDevices" in navigator)) {
    throw new CameraError("The camera only works over a secure (https) connection.");
  }
  if (!("MediaRecorder" in window)) {
    throw new CameraError("This browser cannot record video. Try a newer version.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    throw new CameraError(REASONS[name] ?? "The camera could not be started. Try again.");
  }
}

export function closeCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function isLive(stream: MediaStream | null) {
  return stream?.getVideoTracks().some((track) => track.readyState === "live") ?? false;
}
