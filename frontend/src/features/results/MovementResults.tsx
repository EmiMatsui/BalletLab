import { useId } from "react";
import { describeHeight, MIN_REPS, noteMovement, pickNotes, WORDS } from "../coach/movementFeedback";
import type { Movement, Rep } from "../motion/movements";
import { roundDegrees } from "../motion/plie";

const seconds = (from: number, to: number) => `${((to - from) / 1000).toFixed(1)} s`;
const bend = (value: number | null) => (value === null ? "–" : value < 2.5 ? "0°" : `+${roundDegrees(value)}`);
const LEGS = { both: "", left: "Left", right: "Right" };

interface Props {
  movement: Movement;
  reps: Rep[];
  onSeek: (ms: number) => void;
}

/** What was measured for one movement, and what to say about it. */
export function MovementResults({ movement, reps, onSeek }: Props) {
  const id = useId();
  const { name, many, height } = WORDS[movement];
  const { steady, focuses } = pickNotes(noteMovement(reps));
  const [first] = focuses;
  const oneLeg = movement !== "plie" && movement !== "releve";
  const knees = movement === "plie" ? [] : (["workingBend", "supportingBend"] as const).filter((key) => reps.some((r) => r[key] !== null));
  const columns = {
    workingBend: "Lifted knee",
    supportingBend: movement === "releve" ? "Knees" : "Supporting knee",
  };
  return (
    <section className="plies" aria-labelledby={id}>
      <h3 id={id}>
        {reps.length === 1 ? `1 ${name} found` : `${reps.length || "No"} ${many} found`}
      </h3>
      {reps.length > 0 && (
        <div className="wide reps">
          <table>
            <thead>
              <tr>
                <th scope="col">{name.charAt(0).toUpperCase() + name.slice(1)}</th>
                {oneLeg && <th scope="col">Leg</th>}
                <th scope="col">{height}</th>
                {knees.map((key) => (
                  <th key={key} scope="col">
                    {columns[key]}
                  </th>
                ))}
                <th scope="col">Held</th>
                <th scope="col">Time</th>
                <th scope="col">Video</th>
              </tr>
            </thead>
            <tbody>
              {reps.map((rep, i) => (
                <tr key={`${rep.startMs}-${rep.side}`}>
                  <th scope="row">{i + 1}</th>
                  {oneLeg && <td>{LEGS[rep.side]}</td>}
                  <td>{describeHeight(rep, reps)}</td>
                  {knees.map((key) => (
                    <td key={key}>{bend(rep[key])}</td>
                  ))}
                  <td>{seconds(rep.peakStartMs, rep.peakEndMs)}</td>
                  <td>{seconds(rep.startMs, rep.endMs)}</td>
                  <td>
                    <button className="inline" aria-label={`Watch ${name} ${i + 1}`} onClick={() => onSeek(rep.startMs)}>
                      Watch
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {steady.length + focuses.length > 0 && (
        <div className="feedback" role="group" aria-label={`Feedback on your ${many}`}>
          <ul>
            {steady.map((note) => (
              <li key={note.text}>
                <strong>Steady:</strong> {note.text}
              </li>
            ))}
            {focuses.map((note) => (
              <li key={note.text}>
                <strong>{note.finding.endsWith("knee") ? "Knees:" : "Varied:"}</strong> {note.text}{" "}
                <span className="watch">
                  {[...new Set(note.examples)].map((ms, n) => (
                    <button
                      key={ms}
                      className="inline"
                      aria-label={`Watch example ${n + 1}: ${note.text}`}
                      onClick={() => onSeek(ms)}
                    >
                      Watch at {(ms / 1000).toFixed(1)} s
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {first && (
            <p className="next">
              <strong>Try next:</strong> {first.suggestion}
            </p>
          )}
        </div>
      )}
      {reps.length > 0 && steady.length + focuses.length === 0 && (
        <p>
          {reps.length < MIN_REPS
            ? `Do at least ${MIN_REPS} ${many}${oneLeg ? " with the same leg" : ""} to get feedback on how even they are.`
            : "Nothing stood out: they varied a little, but not enough to mention."}
        </p>
      )}
    </section>
  );
}

export function MovementNotes() {
  return (
    <div className="plies">
      <p className="detail">
        Your movements are compared only with each other, and your knees with how they look when you
        stand. &ldquo;Held&rdquo; is the time close to the highest point. An angle is
        less exact when the leg points partly towards or away from the camera, and is not given when
        it points mostly that way. Keep the camera still and level.
      </p>
      <p className="detail">
        These are estimates. They were tried on drawings, not on real dancers, and no teacher has
        checked them. The app cannot see turnout, posture, arms or how the foot is pointed. Stop if
        anything hurts.
      </p>
    </div>
  );
}
