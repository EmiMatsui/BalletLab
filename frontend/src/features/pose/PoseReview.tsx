import { useEffect, useRef, useState } from "react";
import { analysePlie, type PlieAnalysis, SETTINGS } from "./plie";
import { PlieResults } from "./PlieResults";
import { coverage, findPoses, frameAt, isClear, PoseError, type PoseFrame, type Poses } from "./poses";

const BONES = [
  [11, 12], [11, 23], [12, 24], [23, 24], // body
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], // legs
] as const;
const JOINTS = [...new Set(BONES.flat())];

type State =
  | { name: "idle" }
  | { name: "working"; share: number }
  | { name: "done"; poses: Poses; analysis: PlieAnalysis }
  | { name: "failed"; message: string };

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Plays a video and, when asked, draws the body positions found in it. */
export function PoseReview({ url, maxSeconds }: { url: string; maxSeconds: number }) {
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
        setState({ name: "done", poses: found, analysis: analysePlie(found) });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof PoseError ? error.message : "Something went wrong.";
      setState({ name: "failed", message });
    }
  };

  const cancel = () => {
    work.current?.abort();
    setState({ name: "idle" });
  };

  return (
    <>
      <div className="stage">
        <video ref={player} src={url} controls playsInline aria-label="Your video" />
        {poses && frame?.landmarks && <Skeleton poses={poses} landmarks={frame.landmarks} />}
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
          {coverage(state.poses).body > 0 && <PlieResults analysis={state.analysis} />}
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

function Skeleton({ poses, landmarks }: { poses: Poses; landmarks: PoseFrame["landmarks"] & object }) {
  const { width, height } = poses;
  const point = (id: number) => {
    const mark = landmarks[id];
    return isClear(mark) ? { x: mark.x * width, y: mark.y * height } : null;
  };
  const unit = Math.max(width, height) / 300;
  // An SVG fits its box the same way as the video, so the two stay aligned.
  return (
    <svg className="skeleton" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {["#000", "#ffd84d"].map((color, i) =>
        BONES.map(([from, to]) => {
          const [a, b] = [point(from), point(to)];
          return (
            a && b && (
              <line
                key={`${color}-${from}-${to}`}
                x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke={color}
                strokeWidth={unit * (i ? 1.2 : 2.4)}
              />
            )
          );
        }),
      )}
      {JOINTS.map((id) => {
        const p = point(id);
        return (
          p && (
            <circle key={id} data-joint={id} cx={p.x} cy={p.y} r={unit * 1.8} fill="#ffd84d" stroke="#000" />
          )
        );
      })}
    </svg>
  );
}
