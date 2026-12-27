import { type RefObject, useEffect, useRef, useState } from "react";
import { analysePlie, SETTINGS } from "../motion/plie";
import { legVisible, type LivePoses, openLivePoses, PoseError, type PoseFrame } from "../motion/poses";
import { Skeleton } from "../results/Skeleton";
import { createCues } from "./cues";
import { say, stopSpeaking } from "./speech";

const FRAME_GAP_MS = 60;
const ANALYSE_EVERY_MS = 250;
const SHOW_REMARK_MS = 4000;
/** This many slow frames in a row means the device cannot keep up. One can be chance. */
const SLOW_FRAMES = 5;

interface Props {
  preview: RefObject<HTMLVideoElement | null>;
  /** Counting starts from zero each time this turns true. */
  recording: boolean;
  goal: string | null;
  speak: boolean;
  /** True once coaching works or has given up, and false when it closes. Must be stable. */
  onSettled: (settled: boolean) => void;
}

/**
 * Watches the live picture, counts pliés and makes short remarks. Each frame is
 * finished before the next is taken, so a slow device skips frames and never queues them.
 */
export function LiveCoach({ preview, recording, goal, speak, onSettled }: Props) {
  const [status, setStatus] = useState<"loading" | "ready" | string>("loading");
  const [seen, setSeen] = useState<{ frame: PoseFrame; width: number; height: number }>();
  const [count, setCount] = useState(0);
  const [remark, setRemark] = useState("");
  const [slow, setSlow] = useState(false);
  const now = useRef({ recording, goal, speak });

  useEffect(() => {
    now.current = { recording, goal, speak };
    if (!speak) stopSpeaking();
  }, [recording, goal, speak]);

  useEffect(() => {
    const video = preview.current;
    if (!video) return;
    let open = true;
    let poses: LivePoses | null = null;
    let request = 0;
    let hide: number | undefined;
    let last = 0;
    let analysed = 0;
    let slowFrames = 0;
    let set: { began: number; frames: PoseFrame[]; cue: ReturnType<typeof createCues> } | null = null;

    const follow = () => {
      if (!open || !poses) return;
      request = video.requestVideoFrameCallback(follow);
      const time = performance.now();
      if (time - last < FRAME_GAP_MS) return;
      // The calculation breaks a recording at gaps this long, so nothing would be counted.
      slowFrames = last && time - last > SETTINGS.maxGapMs ? slowFrames + 1 : 0;
      setSlow(slowFrames >= SLOW_FRAMES);
      last = time;
      let frame: PoseFrame;
      try {
        frame = poses.look(time);
      } catch {
        open = false;
        setStatus("Live coaching stopped working. Your recording continues.");
        return;
      }
      const { videoWidth: width, videoHeight: height } = video;
      setSeen({ frame, width, height });

      if (!now.current.recording) {
        set = null;
        return;
      }
      if (!set) {
        set = { began: time, frames: [], cue: createCues(now.current.goal) };
        setCount(0);
        setRemark("");
      }
      set.frames.push({ ...frame, timestampMs: time - set.began });
      if (time - analysed < ANALYSE_EVERY_MS) return;
      analysed = time;
      const { repetitions } = analysePlie({ width, height, frames: set.frames });
      const cue = set.cue(repetitions, legVisible(frame), time);
      if (!cue) return;
      const isNew = cue.count > 0 && cue.text === "";
      setCount(cue.count);
      if (cue.text) {
        setRemark(cue.text);
        window.clearTimeout(hide);
        hide = window.setTimeout(() => setRemark(""), SHOW_REMARK_MS);
      }
      if (now.current.speak) {
        const hidden = cue.text.startsWith("I can't");
        say(isNew ? String(cue.count) : hidden ? cue.text : `${cue.count}. ${cue.text}`);
      }
    };

    openLivePoses(video).then(
      (found) => {
        if (!open) {
          found.close();
          return;
        }
        poses = found;
        setStatus("ready");
        follow();
        onSettled(true);
      },
      (error: unknown) => {
        if (!open) return;
        setStatus(error instanceof PoseError ? error.message : "Something went wrong.");
        onSettled(true); // practice goes on without it
      },
    );
    return () => {
      open = false;
      window.clearTimeout(hide);
      if (request) video.cancelVideoFrameCallback(request);
      poses?.close();
      stopSpeaking();
      onSettled(false);
    };
  }, [preview, onSettled]);

  return (
    <>
      {seen?.frame.landmarks && (
        <Skeleton {...seen} landmarks={seen.frame.landmarks} mirrored />
      )}
      {recording && status === "ready" && (
        <p className="count" aria-label={`${count} pliés so far`}>
          {count}
        </p>
      )}
      <p className="cue" role="status">
        {status === "loading" && "Getting the live coach ready…"}
        {status === "ready" &&
          (slow
            ? "This device is too slow to count live. Your recording is not affected."
            : remark)}
        {status !== "loading" && status !== "ready" && `No live coaching. ${status}`}
      </p>
    </>
  );
}
