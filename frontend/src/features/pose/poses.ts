/** Finds body positions in a finished video, on this device. */

/**
 * Saved with each result, because another model would measure differently. It names
 * the model and the library version in package.json, and a test compares the two.
 */
export const POSE_MODEL = "mediapipe-full-0.10.35";

/** Checks about every second frame of a normal video. */
const MIN_GAP_MS = 60;
/** The plié calculations do not follow movement across a longer gap. */
export const MAX_GAP_MS = 250;
/** Closer than that, to leave room for delays. */
const WANTED_GAP_MS = 100;
const SLOWEST = 0.1; // times normal speed
const WAIT_MS = 15_000;

/** x and y run from 0 to 1 across the picture, and visibility from 0 to 1. */
export interface Landmark {
  x: number;
  y: number;
  visibility: number;
}

export interface PoseFrame {
  timestampMs: number;
  /** All 33 points in MediaPipe's order, or null if nobody was found. Never zeros. */
  landmarks: Landmark[] | null;
}

export interface Poses {
  width: number;
  height: number;
  frames: PoseFrame[];
}

export class PoseError extends Error {}

const LEGS = [23, 24, 25, 26, 27, 28]; // hips, knees, ankles

/** Below this, a point is a guess. The plié settings use the same number. */
export const MIN_VISIBILITY = 0.5;

/** The same rule as PoseFrame.point in backend/motion_engine/pose.py. */
export function isClear(mark: Landmark | undefined): mark is Landmark {
  return (
    !!mark && mark.visibility >= MIN_VISIBILITY && mark.x >= 0 && mark.x <= 1 && mark.y >= 0 && mark.y <= 1
  );
}

/** One leg is enough to count pliés, for example from the side. */
export function legVisible({ landmarks }: PoseFrame) {
  return [[23, 25, 27], [24, 26, 28]].some((leg) => leg.every((id) => isClear(landmarks?.[id])));
}

/** Shares from 0 to 1 of the frames that were checked. */
export function coverage({ frames }: Poses) {
  const share = (matches: (frame: PoseFrame) => boolean) =>
    frames.length ? frames.filter(matches).length / frames.length : 0;
  return {
    body: share((frame) => frame.landmarks !== null),
    legs: share(({ landmarks }) => !!landmarks && LEGS.every((id) => isClear(landmarks[id]))),
  };
}

export function frameAt({ frames }: Poses, seconds: number): PoseFrame | undefined {
  const ms = seconds * 1000;
  const distance = (frame: PoseFrame) => Math.abs(frame.timestampMs - ms);
  let nearest = frames[0];
  for (const frame of frames) {
    if (nearest && distance(frame) > distance(nearest)) break; // they are in order
    nearest = frame;
  }
  return nearest && distance(nearest) <= 2 * WANTED_GAP_MS ? nearest : undefined;
}

function waitForPicture(video: HTMLVideoElement, url: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const fail = () => reject(new PoseError("This browser could not read the video."));
    video.onloadeddata = () => resolve();
    video.onerror = fail;
    signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
    window.setTimeout(fail, WAIT_MS);
    video.src = url;
  });
}

/**
 * Decides what to do with each frame that is shown: check it, skip it because the
 * last one was only just before, or go back because the browser left some out. If the
 * same gap appears again, it is in the video itself or cannot be helped.
 */
export function framePicker() {
  let last = 0;
  let wentBackTo: number | null = null;
  return (ms: number): "check" | "skip" | { backTo: number } => {
    if (ms - last < MIN_GAP_MS) return "skip";
    if (ms - last > MAX_GAP_MS && wentBackTo !== last) {
      wentBackTo = last;
      return { backTo: last };
    }
    last = ms;
    return "check";
  };
}

/** Plays the video and hands over each shown frame with its own time in the video. */
function playThrough(video: HTMLVideoElement, signal: AbortSignal, onFrame: (ms: number) => void) {
  const leaving = new AbortController();
  return new Promise<void>((resolve, reject) => {
    let timer: number;
    const fail = () => reject(new PoseError("This browser could not play the video."));
    const expectFrame = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!document.hidden) fail();
      }, WAIT_MS);
    };
    // Browsers show no frames in a hidden tab, so wait instead of missing them.
    const follow = () => {
      if (document.hidden) {
        video.pause();
      } else {
        expectFrame();
        video.play().catch((error: unknown) => {
          // Hiding the tab interrupts play(), which is not a problem.
          if (!document.hidden && !signal.aborted) reject(error as Error);
        });
      }
    };
    const next: VideoFrameRequestCallback = (_, { mediaTime }) => {
      if (signal.aborted) return;
      expectFrame();
      try {
        onFrame(mediaTime * 1000);
      } catch (error) {
        reject(error as Error);
        return;
      }
      video.requestVideoFrameCallback(next);
    };
    const options = { signal: leaving.signal };
    document.addEventListener("visibilitychange", follow, options);
    signal.addEventListener("abort", () => reject(signal.reason as Error), options);
    leaving.signal.addEventListener("abort", () => window.clearTimeout(timer));
    // Going back at the very end can come just before this event.
    video.onended = () => (video.ended ? resolve() : follow());
    video.onerror = fail;
    video.requestVideoFrameCallback(next);
    follow();
  }).finally(() => {
    leaving.abort();
    video.pause();
  });
}

/** Opens the model and warms it up: the first check is much slower than the rest. */
async function openLandmarker(video: HTMLVideoElement) {
  // The library reads pictures through WebGL, even when it computes on the processor.
  if (!document.createElement("canvas").getContext("webgl2")) {
    throw new PoseError("This needs WebGL, which is turned off or missing in this browser.");
  }
  try {
    const { PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const open = async (delegate: "GPU" | "CPU") => {
      const landmarker = await PoseLandmarker.createFromOptions(
        {
          wasmLoaderPath: "/pose/vision_wasm_internal.js",
          wasmBinaryPath: "/pose/vision_wasm_internal.wasm",
        },
        {
          baseOptions: { modelAssetPath: "/pose/pose_landmarker_full.task", delegate },
          runningMode: "VIDEO",
          numPoses: 1,
        },
      );
      try {
        landmarker.detectForVideo(video, 0);
        return landmarker;
      } catch (error) {
        landmarker.close();
        throw error;
      }
    };
    // The graphics chip is several times faster, but not every one can run the model.
    // Some fail only at the first check.
    if (!hasGraphicsChip()) return await open("CPU");
    return await open("GPU").catch(() => open("CPU"));
  } catch {
    throw new PoseError("The body position model could not be loaded. Check your connection.");
  }
}

/** Programs that imitate a graphics chip, in Chrome, Linux and Windows. */
const IMITATIONS = /swiftshader|llvmpipe|softpipe|basic render|software/i;

/**
 * False if the browser only imitates a graphics chip. That works, but it took about
 * 550 ms per picture where the processor itself took 25. The name is the only sign:
 * Chrome ignores failIfMajorPerformanceCaveat here.
 */
export function hasGraphicsChip() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return false;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at a time
  return !IMITATIONS.test(name);
}

type Landmarker = Awaited<ReturnType<typeof openLandmarker>>;

function lookAt(model: Landmarker, video: HTMLVideoElement, ms: number): PoseFrame {
  const [landmarks] = model.detectForVideo(video, ms).landmarks;
  return {
    timestampMs: ms,
    landmarks: landmarks?.map(({ x, y, visibility }) => ({ x, y, visibility })) ?? null,
  };
}

export interface LivePoses {
  /** What is in the picture now. The time must be later than the last one. */
  look: (ms: number) => PoseFrame;
  close: () => void;
}

/** For a camera preview that is already playing. */
export async function openLivePoses(video: HTMLVideoElement): Promise<LivePoses> {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    await new Promise((resolve) => video.addEventListener("loadeddata", resolve, { once: true }));
  }
  const model = await openLandmarker(video);
  return { look: (ms) => lookAt(model, video, ms), close: () => model.close() };
}

/**
 * Plays the video out of sight and checks frames as they appear, which is much
 * faster than jumping to each one. It takes about as long as the video.
 */
export async function findPoses(
  url: string,
  maxSeconds: number,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<Poses> {
  const tooLong = new PoseError(`Only videos up to ${maxSeconds} seconds can be checked.`);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  let landmarker: Landmarker | undefined;
  try {
    await waitForPicture(video, url, signal);
    // Some recordings do not state their length (Infinity). Those are stopped at the limit.
    const seconds = Number.isFinite(video.duration) ? video.duration : maxSeconds;
    if (seconds > maxSeconds + 1) throw tooLong;
    const model = (landmarker = await openLandmarker(video));
    signal.throwIfAborted();

    const look = (ms: number) => lookAt(model, video, ms);
    const frames = [{ ...look(1), timestampMs: 0 }];
    // The middle of a few, because a single one can be slow by accident.
    const costs = [2, 3, 4, 5, 6].map((ms) => {
      const before = performance.now();
      look(ms);
      return performance.now() - before;
    });
    const cost = costs.sort((a, b) => a - b)[2] ?? WANTED_GAP_MS;
    // On a slow device, play slower rather than miss movement.
    video.playbackRate = Math.min(1, Math.max(SLOWEST, WANTED_GAP_MS / (2 * cost)));

    const pick = framePicker();
    await playThrough(video, signal, (ms) => {
      if (ms > (maxSeconds + 1) * 1000) throw tooLong;
      const step = pick(ms);
      if (step === "skip") return;
      if (step !== "check") {
        video.playbackRate = Math.max(SLOWEST, video.playbackRate / 2);
        video.currentTime = step.backTo / 1000;
        return;
      }
      frames.push(look(ms));
      onProgress(Math.min(1, ms / 1000 / seconds));
    });
    return { width: video.videoWidth, height: video.videoHeight, frames };
  } finally {
    landmarker?.close();
    video.onerror = null;
    video.removeAttribute("src");
    video.load();
  }
}
