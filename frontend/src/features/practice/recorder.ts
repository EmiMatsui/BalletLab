// MP4 first: it can be played and searched on every platform. WebM is the fallback.
const FORMATS = ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

export interface Recording {
  /**
   * The video, however recording ended: Stop, the time limit, or a camera that
   * was unplugged. Null if it was cancelled or nothing was captured.
   */
  finished: Promise<Blob | null>;
  stop: () => void;
  cancel: () => void;
}

/** Records into memory only. Nothing is written to disk or sent anywhere. */
export function startRecording(stream: MediaStream): Recording {
  const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
  let chunks: Blob[] = [];
  let cancelled = false;

  const finished = new Promise<Blob | null>((resolve) => {
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      const blob = cancelled || !chunks.length ? null : new Blob(chunks, { type: recorder.mimeType });
      chunks = [];
      resolve(blob);
    });
  });
  const stop = () => {
    if (recorder.state !== "inactive") recorder.stop();
  };
  recorder.start();
  return {
    finished,
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}
