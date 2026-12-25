import type { Legs, PlieAnalysis, Problem } from "./plie";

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
/** To 5 degrees, because single degrees would suggest more accuracy than there is. */
const about = (degrees: number) => `${Math.round(degrees / 5) * 5}°`;

/** Shows what was measured. It says nothing about whether it was good. */
export function PlieResults({ analysis }: { analysis: PlieAnalysis }) {
  const { problem, legs, repetitions } = analysis;
  if (problem) {
    return (
      <section className="plies" aria-labelledby="plies">
        <h3 id="plies">Pliés were not measured</h3>
        <p>{PROBLEMS[problem]}</p>
      </section>
    );
  }
  return (
    <section className="plies" aria-labelledby="plies">
      <h3 id="plies">
        {repetitions.length === 1 ? "1 plié found" : `${repetitions.length || "No"} pliés found`}
      </h3>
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
                <td>{about(plie.maxBendDeg)}</td>
                <td>{seconds(plie.startMs, plie.bottomStartMs)}</td>
                <td>{seconds(plie.bottomStartMs, plie.bottomEndMs)}</td>
                <td>{seconds(plie.bottomEndMs, plie.endMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {legs && ONE_LEG[legs] && <p>{ONE_LEG[legs]}</p>}
      <p className="detail">
        Only pliés that start and end standing, with both knees bending, are counted. &ldquo;At the
        bottom&rdquo; is the time within 5° of the lowest point, so it is more than zero even without
        a pause. A straight leg is 0°. The bend is measured in the flat picture, so a knee that points towards the camera
        looks straighter than it is.
      </p>
      <p className="detail">
        These are estimates. They have not been checked against real dancers, they do not judge your
        plié, and they are not saved.
      </p>
    </section>
  );
}
