import { type ReactNode, useEffect, useRef, useState } from "react";
import { analysePlie, type PlieAnalysis, SETTINGS } from "./plie";
import type { Plie } from "../coach/feedback";
import { PlieResults } from "./PlieResults";
import { Skeleton } from "./Skeleton";
import { coverage, findPoses, frameAt, PoseError, type PoseFrame, type Poses } from "./poses";

type State =
  | { name: "idle" }
  | { name: "working"; share: number }
  | { name: "done"; poses: Poses; analysis: PlieAnalysis }
  | { name: "failed"; message: string };

const percent = (share: number) => `${Math.round(share * 100)}%`;

interface Props {
  url: string;
  maxSeconds: number;
  goal?: string | null;
  /** The attempt before this one, to compare with. */
  previous?: Plie[] | undefined;
  /** Called once, when the video has been measured. */
  onMeasured?: (analysis: PlieAnalysis) => void;
  /** What to show below the measurements, such as whether they were saved. */
  after?: (analysis: PlieAnalysis) => ReactNode;
}

/** Plays a video and, when asked, draws the body positions found in it. */
export function PoseReview({ url, maxSeconds, goal = null, previous, onMeasured, after }: Props) {
  const [state, setState] = useState<State>({ name: "idle" });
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
        const analysis = analysePlie(found);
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
        {poses && frame?.landmarks && <Skeleton width={poses.width} height={poses.height} landmarks={frame.landmarks} />}
      </div>
      {state.name === "idle" && (
        <>
          <button className="secondary" onClick={() => void start()}>
            Find my pliés
          </button>
          <p className="detail">
            This finds your body positions and measures each plié, on your device. The video is not
            sent anywhere for it. The first time loads about 20 MB.
          </p>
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
          <p>Your pliés could not be measured. {state.message}</p>
          <button onClick={() => void start()}>Try again</button>
        </div>
      )}
      {state.name === "done" && (
        <>
          <Coverage poses={state.poses} />
          {coverage(state.poses).body > 0 && (
            <PlieResults analysis={state.analysis} goal={goal} previous={previous} onSeek={seek} />
          )}
          {after?.(state.analysis)}
        </>
      )}
    </>
  );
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
