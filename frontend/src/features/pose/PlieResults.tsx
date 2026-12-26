import { useId } from "react";
import type { Plie } from "../coach/feedback";
import { PlieFeedback } from "../coach/PlieFeedback";
import { type Legs, type PlieAnalysis, type Problem, roundDegrees, SETTINGS } from "./plie";
import { Timeline } from "./Timeline";

const PROBLEMS: Record<Problem, string> = {
  legs_not_visible: "Your legs were not visible for enough of the video.",
  tracking_too_broken: "Your legs could not be followed for long enough at a time.",
  no_standing_position: "No standing position was found. Start and finish each plié standing.",
};
const ONE_LEG: Partial<Record<Legs, string>> = {
  left: "Only your left leg was clear enough, so it was measured alone.",
  right: "Only your right leg was clear enough, so it was measured alone.",
};

const seconds = (from: number, to: number) => `${((to - from) / 1000).toFixed(1)} s`;

/** Shows what was measured in a video just now. */
export function PlieResults({
  analysis,
  goal,
  previous,
  onSeek,
}: {
  analysis: PlieAnalysis;
  goal: string | null;
  previous?: Plie[] | undefined;
  onSeek: (ms: number) => void;
}) {
  const { problem, legs, repetitions } = analysis;
  if (problem || !legs) {
    return (
      <section className="plies">
        <h3>Pliés were not measured</h3>
        {problem && <p>{PROBLEMS[problem]}</p>}
      </section>
    );
  }
  // Long enough to hide a plié. Shorter ones are only unclear edges.
  const lost = analysis.phases
    .filter((phase) => phase.state === "unknown")
    .map((phase) => phase.endMs - phase.startMs)
    .filter((ms) => ms >= SETTINGS.minDurationMs)
    .reduce((sum, ms) => sum + ms, 0);
  return (
    <>
      <Timeline phases={analysis.phases} onSeek={onSeek} />
      <PlieTable heading="h3" legs={legs} repetitions={repetitions} />
      {lost > 0 && (
        <p className="notice">
          {seconds(0, lost)} of the video could not be recognized, so any pliés there were not
          counted. This happens when the video skips, the legs are hidden, or a movement does not
          start and end standing.
        </p>
      )}
      <PlieFeedback
        heading="h3"
        plies={repetitions}
        goal={goal}
        previous={previous}
        onSeek={onSeek}
      />
      <PlieNotes />
    </>
  );
}

interface TableProps {
  heading: "h3" | "h4";
  legs: Legs;
  repetitions: Plie[];
}

/** It says nothing about whether a plié was good. */
export function PlieTable({ heading: Heading, legs, repetitions }: TableProps) {
  const id = useId();
  return (
    <section className="plies" aria-labelledby={id}>
      <Heading id={id}>
        {repetitions.length === 1 ? "1 plié found" : `${repetitions.length || "No"} pliés found`}
      </Heading>
      {repetitions.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Plié</th>
              <th scope="col">Knee bend</th>
              <th scope="col">Down</th>
              <th scope="col">At the bottom</th>
              <th scope="col">Up</th>
            </tr>
          </thead>
          <tbody>
            {repetitions.map((plie, i) => (
              <tr key={plie.startMs}>
                <th scope="row">{i + 1}</th>
                <td>{roundDegrees(plie.maxBendDeg)}</td>
                <td>{seconds(plie.startMs, plie.bottomStartMs)}</td>
                <td>{seconds(plie.bottomStartMs, plie.bottomEndMs)}</td>
                <td>{seconds(plie.bottomEndMs, plie.endMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ONE_LEG[legs] && <p>{ONE_LEG[legs]}</p>}
    </section>
  );
}

export function PlieNotes() {
  return (
    <div className="plies">
      <p className="detail">
        Only pliés that start and end standing, with both knees bending, are counted. &ldquo;At the
        bottom&rdquo; is the time within 5° of the lowest point, so it is more than zero even without
        a pause. A straight leg is 0°. The bend is measured in the flat picture, so a knee that
        points towards the camera looks straighter than it is.
      </p>
      <p className="detail">
        These are estimates. They have not been checked against real dancers, and they do not judge
        your plié.
      </p>
    </div>
  );
}
