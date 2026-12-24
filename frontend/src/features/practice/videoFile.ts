/** Checks a chosen video before anything else happens to it. The server checks again. */

export const ACCEPTED_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type VideoType = (typeof ACCEPTED_TYPES)[number];

export class VideoFileError extends Error {}

/** Recorders report types like "video/mp4;codecs=avc1"; only the first part matters. */
export function videoType(blob: Blob): VideoType | undefined {
  const base = blob.type.split(";")[0]?.trim().toLowerCase();
  return ACCEPTED_TYPES.find((type) => type === base);
}

function readDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const finish = (settle: () => void) => {
      window.clearTimeout(timer);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      settle();
    };
    const fail = () =>
      finish(() => reject(new VideoFileError("This browser cannot play that video. Try an MP4.")));
    const timer = window.setTimeout(fail, 10_000);
    video.preload = "metadata";
    video.onloadedmetadata = () => (video.videoWidth ? finish(() => resolve(video.duration)) : fail());
    video.onerror = fail;
    video.src = url;
  });
}

/** Returns an object URL for playback. The caller must revoke it. */
export async function openVideoFile(
  file: File,
  limits: { max_bytes: number; max_seconds: number },
): Promise<string> {
  if (!videoType(file)) throw new VideoFileError("Choose an MP4, MOV or WebM video.");
  if (file.size === 0) throw new VideoFileError("This file is empty.");
  if (file.size > limits.max_bytes) {
    throw new VideoFileError(
      `This video is too large. The limit is ${Math.floor(limits.max_bytes / 1_000_000)} MB.`,
    );
  }
  const url = URL.createObjectURL(file);
  try {
    const seconds = await readDuration(url);
    // Some recordings do not state their length (Infinity). The server measures those.
    if (Number.isFinite(seconds) && seconds > limits.max_seconds + 1) {
      throw new VideoFileError(
        `This video is ${Math.round(seconds)} seconds long. The limit is ${limits.max_seconds}. Trim it, then try again.`,
      );
    }
    return url;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
