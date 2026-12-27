import { useState } from "react";
import type { UserApi } from "../../services/api";
import { Explain, type MovementNote } from "../coach/Explain";
import { noteMovement, WORDS } from "../coach/movementFeedback";
import { type Movement, MOVEMENTS, type Rep } from "../motion/movements";
import { largest, type Part } from "../motion/parts";
import { MovementNotes, MovementResults } from "../results/MovementResults";
import { roundDegrees } from "../motion/plie";
import type { Poses } from "../motion/poses";

type Label = Movement | "other";

interface Props {
  parts: Part[];
  poses: Poses;
  onSeek: (ms: number) => void;
  api: UserApi;
  canExplain: boolean;
  onSignedOut: (reason: string) => void;
}

const time = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const start = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const listed = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;

/** What the app thinks it was, or null if it cannot tell. */
const guess = (part: Part): Label | null =>
  part.kind === "movement" ? (part.reps[0]?.movement ?? null) : null;

const PATTERNS: Partial<Record<MovementNote["finding"], string>> = {
  keep_height: "the last ones were smaller than the first",
  same_height: "the height or depth varied",
  tempo: "the tempo varied",
  sides: "one leg went higher",
  working_knee: "the knee of the lifted leg bent",
  supporting_knee: "the standing knees bent",
};

/** The parts of a video, which the dancer can correct, and feedback on what was measured. */
export function Sequence({ parts, poses, onSeek, api, canExplain, onSignedOut }: Props) {
  const [labels, setLabels] = useState<Record<number, Label>>({});
  const labelOf = (part: Part, i: number) => labels[i] ?? guess(part);

  if (!parts.length) {
    return (
      <section className="plies">
        <h2>No movement was found</h2>
        <p>The dancer stood still, or moved too little to tell.</p>
      </section>
    );
  }

  // Only what the app measured as this movement counts. A label alone has no measurements.
  const measured = (movement: Movement): Rep[] =>
    parts.flatMap((part, i) =>
      labelOf(part, i) === movement ? part.reps.filter((rep) => rep.movement === movement) : [],
    );
  const present = MOVEMENTS.map((movement) => ({ movement, reps: measured(movement) })).filter(
    ({ reps }) => reps.length > 0,
  );
  const notes = present.flatMap(({ movement, reps }) =>
    noteMovement(reps).map((note): MovementNote => ({ ...note, movement })),
  );
  const recurring = Object.entries(PATTERNS).flatMap(([finding, words]) => {
    const where = new Set(
      notes.filter((n) => n.finding === finding && n.kind === "focus").map((n) => WORDS[n.movement].many),
    );
    return where.size > 1 ? [`In your ${listed([...where])}, ${words}.`] : [];
  });

  const first = poses.frames[0]?.timestampMs ?? 0;
  const length = (poses.frames.at(-1)?.timestampMs ?? 0) - first;
  const known = parts.filter((part, i) => {
    const label = labelOf(part, i);
    return part.reps.some((rep) => rep.movement === label);
  }).length;

  return (
    <>
      <h2>What happened</h2>
      <p>
        {known} of {parts.length} {parts.length === 1 ? "part" : "parts"} recognized. The app can
        mistake one movement for another, so correct it where it is wrong.
      </p>
      {/* A shortcut for a mouse or finger. The list below has the same information. */}
      <div className="sequence" aria-hidden="true">
        {length > 0 &&
          parts.map((part, i) => (
            <span
              key={part.startMs}
              className={part.reps.some((rep) => rep.movement === labelOf(part, i)) ? "bottom" : "unknown"}
              style={{
                left: `${((part.startMs - first) / length) * 100}%`,
                width: `${((part.endMs - part.startMs) / length) * 100}%`,
              }}
              onClick={() => onSeek(part.startMs)}
            >
              {i + 1}
            </span>
          ))}
      </div>
      <ol className="history parts" aria-label="Parts of the video">
        {parts.map((part, i) => {
          const label = labelOf(part, i);
          const candidates = [...new Set(part.reps.map((rep) => rep.movement))];
          const count = part.reps.filter((rep) => rep.movement === label).length;
          const words = label && label !== "other" ? WORDS[label] : null;
          return (
            <li key={part.startMs}>
              <h3>
                Part {i + 1}:{" "}
                {words
                  ? count > 0
                    ? `${count} ${count === 1 ? words.name : words.many}`
                    : words.name
                  : part.kind === "unseen"
                    ? "legs not visible"
                    : "not recognized"}
              </h3>
              <p className="detail">
                {time(part.startMs)} to {time(part.endMs)}.{" "}
                {!label && candidates.length > 1 && (
                  <>It could be {candidates.map((m) => WORDS[m].name).join(" or ")}. Choose the right one to get feedback. </>
                )}
                {part.kind === "unclear" && !count && <PartFacts poses={poses} part={part} />}
                {words && !count && "You named this one. It was not measured, so there is no feedback on it."}
              </p>
              <div className="actions">
                <button className="inline" aria-label={`Watch part ${i + 1}`} onClick={() => onSeek(part.startMs)}>
                  Watch
                </button>
              </div>
              {part.kind !== "unseen" && (
                <label>
                  This was
                  <select
                    aria-label={`Part ${i + 1} was`}
                    value={label ?? ""}
                    onChange={(event) => setLabels({ ...labels, [i]: event.target.value as Label })}
                  >
                    {!label && <option value="">Not recognized</option>}
                    {MOVEMENTS.map((movement) => (
                      <option key={movement} value={movement}>
                        {start(WORDS[movement].name)}
                      </option>
                    ))}
                    <option value="other">Something else</option>
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ol>
      <h2>Feedback</h2>
      {present.length === 0 && (
        <p>Nothing was measured that the app can give feedback on.</p>
      )}
      {recurring.length > 0 && (
        <div className="notice">
          <h3>Seen in more than one movement</h3>
          <ul className="evidence">
            {recurring.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {present.map(({ movement, reps }) => (
        <MovementResults key={movement} movement={movement} reps={reps} onSeek={onSeek} />
      ))}
      {canExplain && <Explain api={api} notes={notes} onSignedOut={onSignedOut} />}
      <MovementNotes />
    </>
  );
}

/** Says what the legs did, without a name for it. */
function PartFacts({ poses, part }: { poses: Poses; part: Part }) {
  const { bend, lift } = largest(poses, part);
  return (
    <>
      A knee bent up to {roundDegrees(bend)}, and a leg was up to {roundDegrees(lift)} from vertical.{" "}
    </>
  );
}
