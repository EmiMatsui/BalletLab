import { useEffect, useMemo, useRef, useState } from "react";
import { type Capabilities, getCapabilities } from "../../services/api";
import { analysePlie, bendCurve, type PlieAnalysis, roundDegrees } from "../motion/plie";
import { findPoses, frameAt, PoseError, type Poses } from "../motion/poses";
import { Skeleton } from "../results/Skeleton";
import { ACCEPTED_TYPES, openVideoFile, VideoFileError } from "../../shared/videoFile";
import { align, type Curve, resample } from "./align";

const POINTS = 60;
const SIDES = ["yours", "reference"] as const;
type Side = (typeof SIDES)[number];
const NAMES: Record<Side, string> = { yours: "Your video", reference: "Reference video" };

interface Measured {
  poses: Poses;
  analysis: PlieAnalysis;
}
type State =
  | { name: "choosing" }
  | { name: "working"; side: Side; share: number }
  | { name: "done"; found: Record<Side, Measured> };

/** Both videos stay in this browser tab. */
export function ComparePage() {
  const [limits, setLimits] = useState<Capabilities["video"] | null>(null);
  const [urls, setUrls] = useState<Partial<Record<Side, string>>>({});
  const [state, setState] = useState<State>({ name: "choosing" });
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const held = useRef<{ open: boolean; urls: Partial<Record<Side, string>>; work: AbortController | null }>({
    open: false,
    urls: {},
    work: null,
  });

  useEffect(() => {
    const things = held.current;
    things.open = true;
    getCapabilities().then(
      ({ video }) => {
        if (things.open) setLimits(video);
      },
      () => {
        if (things.open) setProblem("The server could not be reached. Reload the page.");
      },
    );
    return () => {
      things.open = false;
      things.work?.abort();
      Object.values(things.urls).forEach((url) => URL.revokeObjectURL(url));
      things.urls = {};
    };
  }, []);

  const choose = async (side: Side, file: File | undefined) => {
    if (!file || !limits) return;
    setProblem("");
    held.current.work?.abort();
    setState({ name: "choosing" });
    setChecking(true); // comparing now would measure the old video
    try {
      const url = await openVideoFile(file, limits);
      if (!held.current.open) {
        URL.revokeObjectURL(url);
        return;
      }
      const before = held.current.urls[side];
      if (before) URL.revokeObjectURL(before);
      held.current.urls = { ...held.current.urls, [side]: url };
      setUrls(held.current.urls);
    } catch (error) {
      if (!held.current.open) return;
      setProblem(error instanceof VideoFileError ? error.message : "Something went wrong.");
    } finally {
      setChecking(false);
    }
  };

  const compare = async () => {
    if (!limits) return;
    const work = new AbortController();
    held.current.work = work;
    setProblem("");
    const measureSide = async (side: Side): Promise<Measured> => {
      setState({ name: "working", side, share: 0 });
      const poses = await findPoses(urls[side] ?? "", limits.max_seconds, work.signal, (share) => {
        if (!work.signal.aborted) setState({ name: "working", side, share });
      });
      return { poses, analysis: analysePlie(poses) };
    };
    try {
      // One after the other, because each needs the whole graphics chip.
      const yours = await measureSide("yours");
      const reference = await measureSide("reference");
      if (!work.signal.aborted) setState({ name: "done", found: { yours, reference } });
    } catch (error) {
      if (work.signal.aborted) return;
      setProblem(error instanceof PoseError ? error.message : "Something went wrong. Try again.");
      setState({ name: "choosing" });
    }
  };

  return (
    <main>
      <h1>Compare two videos</h1>
      <p>
        Choose a video of your pliés, and one to compare it with: your teacher&apos;s, or an older one
        of yours. Both stay in this browser tab and are not sent anywhere. Use only videos you have
        permission to use.
      </p>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
      <section aria-label="Choose videos">
        {SIDES.map((side) => (
          <div key={side}>
            <label className="button file">
              {urls[side] ? `Change: ${NAMES[side].toLowerCase()}` : `Choose: ${NAMES[side].toLowerCase()}`}
              <input
                type="file"
                accept={ACCEPTED_TYPES.join(",")}
                disabled={!limits || checking || state.name === "working"}
                onChange={(event) => void choose(side, event.target.files?.[0])}
              />
            </label>
            {urls[side] && <span className="chosen"> Ready</span>}
          </div>
        ))}
        {state.name === "choosing" && (
          <button disabled={checking || !urls.yours || !urls.reference} onClick={() => void compare()}>
            Compare
          </button>
        )}
        {state.name === "working" && (
          <>
            <label>
              Measuring {NAMES[state.side].toLowerCase()}…
              <progress value={state.share} />
            </label>
            <button
              className="secondary"
              onClick={() => {
                held.current.work?.abort();
                setState({ name: "choosing" });
              }}
            >
              Cancel
            </button>
          </>
        )}
      </section>
      {state.name === "done" && urls.yours && urls.reference && (
        <Comparison found={state.found} urls={{ yours: urls.yours, reference: urls.reference }} />
      )}
    </main>
  );
}

interface ComparisonProps {
  found: Record<Side, Measured>;
  urls: Record<Side, string>;
}

function Comparison({ found, urls }: ComparisonProps) {
  const [chosen, setChosen] = useState<Record<Side, number>>({ yours: 0, reference: 0 });
  const [at, setAt] = useState(0);
  const videos = useRef<Partial<Record<Side, HTMLVideoElement | null>>>({});

  const plies = {
    yours: found.yours.analysis.repetitions[chosen.yours],
    reference: found.reference.analysis.repetitions[chosen.reference],
  };
  const matched = useMemo(() => {
    const curve = (side: Side): Curve | null => {
      const plie = found[side].analysis.repetitions[chosen[side]];
      if (!plie) return null;
      const inside = bendCurve(found[side].poses).filter(
        ({ ms }) => ms >= plie.startMs && ms <= plie.endMs,
      );
      return resample({ ms: inside.map((s) => s.ms), value: inside.map((s) => s.bend) }, POINTS);
    };
    const [yours, reference] = [curve("yours"), curve("reference")];
    const alignment = yours && reference && align(yours.value, reference.value);
    return alignment ? { yours, reference, alignment } : null;
  }, [found, chosen]);

  // The videos follow whatever is chosen, by the slider or by picking another plié.
  const [i, j] = matched?.alignment.path[Math.min(at, matched.alignment.path.length - 1)] ?? [0, 0];
  const yoursMs = matched?.yours.ms[i] ?? 0;
  const referenceMs = matched?.reference.ms[j] ?? 0;
  useEffect(() => {
    const { yours, reference } = videos.current;
    if (yours) yours.currentTime = yoursMs / 1000;
    if (reference) reference.currentTime = referenceMs / 1000;
  }, [yoursMs, referenceMs]);

  const missing = SIDES.filter((side) => found[side].analysis.repetitions.length === 0);
  if (missing.length || !plies.yours || !plies.reference || !matched) {
    return (
      <section role="status" className="notice">
        <h2>These videos cannot be compared</h2>
        <p>
          {missing.length
            ? `No plié was found in: ${missing.map((side) => NAMES[side].toLowerCase()).join(", ")}.`
            : "These pliés could not be matched."}{" "}
          Each plié should start and end standing, with the whole body in the picture.
        </p>
      </section>
    );
  }

  const { path, meanDifference } = matched.alignment;
  const moment: Record<Side, number> = { yours: yoursMs, reference: referenceMs };
  const bend: Record<Side, number> = {
    yours: matched.yours.value[i] ?? 0,
    reference: matched.reference.value[j] ?? 0,
  };
  const rows: [string, (side: Side) => number, (value: number) => string][] = [
    ["Deepest knee bend", (s) => plies[s]?.maxBendDeg ?? NaN, roundDegrees],
    ["Going down", (s) => ((plies[s]?.bottomStartMs ?? NaN) - (plies[s]?.startMs ?? NaN)) / 1000, seconds],
    ["At the bottom", (s) => ((plies[s]?.bottomEndMs ?? NaN) - (plies[s]?.bottomStartMs ?? NaN)) / 1000, seconds],
    ["Coming up", (s) => ((plies[s]?.endMs ?? NaN) - (plies[s]?.bottomEndMs ?? NaN)) / 1000, seconds],
  ];

  return (
    <section aria-labelledby="result">
      <h2 id="result">Side by side</h2>
      <div className="pair">
        {SIDES.map((side) => {
          const { poses, analysis } = found[side];
          const landmarks = frameAt(poses, moment[side] / 1000)?.landmarks;
          return (
            <div key={side}>
              <h3 className={side}>{NAMES[side]}</h3>
              <div className="stage">
                <video
                  ref={(element) => {
                    videos.current[side] = element;
                  }}
                  src={urls[side]}
                  onLoadedData={(event) => {
                    event.currentTarget.currentTime = moment[side] / 1000;
                  }}
                  muted
                  playsInline
                  preload="auto"
                  aria-label={NAMES[side]}
                />
                {landmarks && (
                  <Skeleton width={poses.width} height={poses.height} landmarks={landmarks} />
                )}
              </div>
              <label>
                Plié
                <select
                  value={chosen[side]}
                  onChange={(event) => {
                    setChosen({ ...chosen, [side]: Number(event.target.value) });
                    setAt(0);
                  }}
                >
                  {analysis.repetitions.map((plie, n) => (
                    <option key={plie.startMs} value={n}>
                      {n + 1} of {analysis.repetitions.length}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        })}
      </div>
      <label>
        Move through the plié
        <input
          type="range"
          min={0}
          max={path.length - 1}
          value={Math.min(at, path.length - 1)}
          aria-valuetext={`Your knees ${roundDegrees(bend.yours)}, reference ${roundDegrees(bend.reference)}`}
          onChange={(event) => setAt(Number(event.target.value))}
        />
      </label>
      <p className="detail">
        Both videos show the same part of the movement, even if one is slower. Here your knees are
        bent {roundDegrees(bend.yours)}, and {roundDegrees(bend.reference)} in the reference.
      </p>
      <CurveChart curves={matched} moment={moment} bend={bend} />
      <table>
        <thead>
          <tr>
            <th scope="col">Measured</th>
            <th scope="col">You</th>
            <th scope="col">Reference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, value, format]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{format(value("yours"))}</td>
              <td>{format(value("reference"))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        With the timing matched, your knee bends differed by about {roundDegrees(meanDifference)} on average.
      </p>
      {found.yours.analysis.legs !== found.reference.analysis.legs && (
        <p className="notice">
          Different legs could be seen in the two videos, so the camera was probably in a different
          place. That alone changes these numbers.
        </p>
      )}
      <p className="detail">
        A difference is not a mistake: bodies, exercises and camera positions differ. Film from the
        same place for a fairer comparison. These are estimates, and have not been checked against
        real dancers.
      </p>
    </section>
  );
}

const seconds = (value: number) => `${value.toFixed(1)} s`;
const [W, H] = [640, 220];
const [LEFT, RIGHT, TOP, BOTTOM] = [44, 90, 12, 28];

/** Real time, so a slower plié is a longer line. */
function CurveChart({
  curves,
  moment,
  bend,
}: {
  curves: Record<Side, Curve>;
  moment: Record<Side, number>;
  bend: Record<Side, number>;
}) {
  const since = (side: Side, ms: number) => ms - (curves[side].ms[0] ?? 0);
  const longest = Math.max(...SIDES.map((side) => since(side, curves[side].ms.at(-1) ?? 0)));
  const top = Math.max(30, Math.ceil(Math.max(...SIDES.flatMap((s) => curves[s].value)) / 30) * 30);
  const x = (ms: number) => LEFT + ((W - LEFT - RIGHT) * ms) / longest;
  // Down in the picture is down in the plié.
  const y = (value: number) => TOP + ((H - TOP - BOTTOM) * value) / top;
  return (
    <figure className="curves">
      <figcaption>
        <strong>Knee bend over time</strong>
        <span className="key-line yours">You</span>
        <span className="key-line reference">Reference</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Knee bend over time in both videos. The table below has the main numbers.">
        {[0, top / 2, top].map((value) => (
          <g key={value}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(value)} y2={y(value)} />
            <text x={LEFT - 6} y={y(value) + 4} textAnchor="end">{value}°</text>
          </g>
        ))}
        <text x={LEFT} y={H - 6}>0 s</text>
        <text x={W - RIGHT} y={H - 6} textAnchor="end">{seconds(longest / 1000)}</text>
        {SIDES.map((side) => (
          <g key={side} className={side}>
            <polyline
              className="line"
              points={curves[side].ms
                .map((ms, n) => `${x(since(side, ms))},${y(curves[side].value[n] ?? 0)}`)
                .join(" ")}
            />
            <circle className="dot" cx={x(since(side, moment[side]))} cy={y(bend[side])} r={6} />
          </g>
        ))}
      </svg>
    </figure>
  );
}
