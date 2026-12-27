import { type ReactNode, useEffect, useRef, useState } from "react";
import { SETTINGS } from "../motion/plie";
import { coverage, findPoses, frameAt, PoseError, type PoseFrame, type Poses } from "../motion/poses";
import { Skeleton } from "./Skeleton";

type State<T> =
  | { name: "idle" }
  | { name: "working"; share: number }
  | { name: "done"; poses: Poses; analysis: T }
  | { name: "failed"; message: string };

const percent = (share: number) => `${Math.round(share * 100)}%`;

export interface Found<T> {
  analysis: T;
  poses: Poses;
  /** Plays the video from a moment. */
  seek: (ms: number) => void;
}

interface Props<T> {
  url: string;
  maxSeconds: number;
  /** The button that starts it, for example "Find my pliés". */
  action: string;
  explanation: string;
  /** For example "Your pliés could not be measured." */
  failure: string;
  analyse: (poses: Poses) => T;
  /** Called once, when the video has been measured. */
  onMeasured?: ((analysis: T) => void) | undefined;
  /** What to show for the result. */
  children: (found: Found<T>) => ReactNode;
}

/** Plays a video and, when asked, finds and draws the body positions in it. */
export function VideoReview<T>({
  url,
  maxSeconds,
  action,
  explanation,
  failure,
  analyse,
  onMeasured,
  children,
}: Props<T>) {
  const [state, setState] = useState<State<T>>({ name: "idle" });
  const [frame, setFrame] = useState<PoseFrame>();
  const player = useRef<HTMLVideoElement>(null);
  const work = useRef<AbortController>(null);

  useEffect(() => () => work.current?.abort(), []);

  const poses = state.name === "done" ? state.poses : null;
  useEffect(() => {
    if (!poses) return;
    let next: number;
    const follow = () => {
      if (player.current) setFrame(frameAt(poses, player.current.currentTime));
      next = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(next);
  }, [poses]);

  const start = async () => {
    const controller = new AbortController();
    work.current = controller;
    setState({ name: "working", share: 0 });
    try {
      const found = await findPoses(url, maxSeconds, controller.signal, (share) => {
        if (!controller.signal.aborted) setState({ name: "working", share });
      });
      if (!controller.signal.aborted) {
        const analysis = analyse(found);
        setState({ name: "done", poses: found, analysis });
        onMeasured?.(analysis);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof PoseError ? error.message : "Something went wrong.";
      setState({ name: "failed", message });
    }
  };

  const seek = (ms: number) => {
    const video = player.current;
    if (!video) return;
    video.currentTime = ms / 1000;
    video.scrollIntoView({ block: "nearest" });
    video.play().catch(() => undefined); // it can still be started by hand
  };

  const cancel = () => {
    work.current?.abort();
    setState({ name: "idle" });
  };

  return (
    <>
      <div className="stage">
        <video ref={player} src={url} controls playsInline aria-label="Your video" />
        {poses && frame?.landmarks && (
          <Skeleton width={poses.width} height={poses.height} landmarks={frame.landmarks} />
        )}
      </div>
      {state.name === "idle" && (
        <>
          <button className="secondary" onClick={() => void start()}>
            {action}
          </button>
          <p className="detail">{explanation}</p>
        </>
      )}
      {state.name === "working" && (
        <>
          <label>
            Finding body positions…
            <progress value={state.share} />
          </label>
          <button className="secondary" onClick={cancel}>
            Cancel
          </button>
        </>
      )}
      {state.name === "failed" && (
        <div role="alert" className="notice">
          <p>
            {failure} {state.message}
          </p>
          <button onClick={() => void start()}>Try again</button>
        </div>
      )}
      {state.name === "done" && (
        <>
          <Coverage poses={state.poses} />
          <Result analysis={state.analysis} poses={state.poses} seek={seek}>
            {children}
          </Result>
        </>
      )}
    </>
  );
}

function Result<T>({ children, ...found }: Found<T> & Pick<Props<T>, "children">) {
  return children(found);
}

function Coverage({ poses }: { poses: Poses }) {
  const { body, legs } = coverage(poses);
  return (
    <div role="status">
      {body === 0 ? (
        <p>Nobody was found in this video.</p>
      ) : (
        <p>
          A body was found in {percent(body)} of the video. Both legs were clear in {percent(legs)}.
        </p>
      )}
      {legs < SETTINGS.minCoverage && (
        <p>
          Try again with your whole body, from head to feet, in the picture, good light, and the
          camera no more than 4 metres away.
        </p>
      )}
      {body > 0 && (
        <p className="detail">
          The lines are the computer&apos;s estimate and can be wrong.
        </p>
      )}
    </div>
  );
}
