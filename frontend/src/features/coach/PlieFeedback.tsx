import { changes, describeFocus, focusOfGoal, giveFeedback, MIN_PLIES, type Plie } from "./feedback";

interface Props {
  heading: "h3" | "h4";
  plies: Plie[];
  goal: string | null;
  /** The attempt measured before this one in the same practice, if it can be compared. */
  previous?: Plie[] | undefined;
  /** Shows a moment in the video, when there is one. */
  onSeek?: ((ms: number) => void) | undefined;
}

export function PlieFeedback({ heading: Heading, plies, goal, previous, onSeek }: Props) {
  if (plies.length < MIN_PLIES) {
    return (
      <p className="detail">
        Do at least {MIN_PLIES} pliés in one attempt to get feedback on how even they are.
      </p>
    );
  }
  const { steady, focuses } = giveFeedback(plies, goal);
  // An empty list of changes must mean "no difference", never "could not compare".
  const earlier = previous && previous.length >= MIN_PLIES ? previous : null;
  const changed = earlier ? changes(earlier, plies) : [];
  const [first] = focuses;
  return (
    <section className="feedback" aria-label="Feedback">
      <Heading>Feedback</Heading>
      {goal && !focusOfGoal(goal) && (
        <p>
          Your goal was &ldquo;{goal}&rdquo;. That cannot be measured yet, so look for it yourself
          when you watch the video. This is what was measured:
        </p>
      )}
      <ul>
        {steady.map((o) => (
          <li key={o.focus}>
            <strong>Steady:</strong> {o.text}
          </li>
        ))}
        {focuses.map((o) => (
          <li key={o.focus}>
            <strong>Varied:</strong> {o.text}{" "}
            {onSeek && (
              <span className="watch">
                {o.examples.map((n) => {
                  const plie = plies[n];
                  return (
                    plie && (
                      <button
                        key={n}
                        className="inline"
                        // Two differences can show best in the same plié.
                        aria-label={`Watch plié ${n + 1}: ${describeFocus(o.focus).title.toLowerCase()}`}
                        onClick={() => onSeek(plie.startMs)}
                      >
                        Watch plié {n + 1}
                      </button>
                    )
                  );
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
      {steady.length + focuses.length === 0 && (
        <p>Nothing stood out: your pliés varied a little, but not enough to mention.</p>
      )}
      {first && (
        <p className="next">
          <strong>Try next: {describeFocus(first.focus).title.toLowerCase()}.</strong>{" "}
          {first.suggestion}
        </p>
      )}
      {!first && steady.length > 0 && (
        <p className="next">
          <strong>Try next:</strong> one or two more pliés, keeping them as even as these.
        </p>
      )}
      {earlier && (
        <>
          <p>
            <strong>Compared with your last measured attempt:</strong>
          </p>
          <ul>
            {changed.map((line) => (
              <li key={line}>{line}</li>
            ))}
            {changed.length === 0 && <li>No clear difference in what was measured.</li>}
          </ul>
        </>
      )}
      <p className="detail">
        Your pliés are compared only with each other, not with an ideal. The app cannot see turnout,
        heels, posture or arms, so ask a teacher about those. Stop if anything hurts.
      </p>
    </section>
  );
}
