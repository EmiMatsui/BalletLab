import { useEffect, useRef, useState } from "react";
import { ApiError, type Explanation, isSignInProblem, type UserApi } from "../../services/api";
import type { Movement } from "../motion/movements";
import type { Note } from "./movementFeedback";

export interface MovementNote extends Note {
  movement: Movement;
}

interface Props {
  api: UserApi;
  notes: MovementNote[];
  onSignedOut: (reason: string) => void;
}

/** The clearest things first. More would only make the answer longer. */
const MAX_FACTS = 6;

type State =
  | { name: "closed" }
  | { name: "asking" }
  | { name: "waiting" }
  | { name: "failed"; message: string }
  | { name: "answered"; answer: Explanation };

/** Lets the dancer send results to Gemini, each time only after agreeing to it. */
export function Explain({ api, notes, onSignedOut }: Props) {
  const chosen = [...notes].sort((a, b) => b.severity - a.severity).slice(0, MAX_FACTS);
  if (!chosen.length) return null;
  // Other results need another agreement.
  return <Panel key={JSON.stringify(chosen)} api={api} notes={chosen} onSignedOut={onSignedOut} />;
}

/** The button that opened this is gone, so the keyboard continues here. */
const focusOnce = (element: HTMLElement | null) => element?.focus();

function Panel({ api, notes, onSignedOut }: Props) {
  const [state, setState] = useState<State>({ name: "closed" });
  const [agreed, setAgreed] = useState(false);
  const work = useRef<AbortController>(null);
  useEffect(() => () => work.current?.abort(), []);

  const ask = async () => {
    const controller = new AbortController();
    work.current = controller;
    setState({ name: "waiting" });
    try {
      const facts = notes.map(({ movement, finding, kind, side, amount, unit, count }) => ({
        movement,
        finding,
        kind,
        side,
        amount,
        unit,
        count,
      }));
      const answer = await api.explain(facts, controller.signal);
      if (!controller.signal.aborted) setState({ name: "answered", answer });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isSignInProblem(error)) onSignedOut(error.message);
      else setState({ name: "failed", message: error instanceof ApiError ? error.message : "Something went wrong." });
    }
  };

  if (state.name === "closed") {
    return (
      <p>
        <button className="secondary" onClick={() => setState({ name: "asking" })}>
          Explain this with Gemini
        </button>
      </p>
    );
  }
  if (state.name === "answered") {
    const { answer } = state;
    return (
      <section className="notice explain" aria-label="Gemini's explanation">
        <h3>In Gemini&apos;s words</h3>
        <p role="status">{answer.summary}</p>
        <h4>Ideas for next time</h4>
        <ol>
          {answer.plan.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="detail">
          Written by Google&apos;s {answer.model} from the results above. It has not seen you dance,
          and it can be wrong. If it says something else than the results, trust the results.
        </p>
        <details>
          <summary>What was sent to Google</summary>
          <ul className="evidence">
            {answer.sent.map((sentence) => (
              <li key={sentence}>{sentence}</li>
            ))}
          </ul>
        </details>
      </section>
    );
  }
  return (
    <section
      className="notice explain"
      aria-label="Explain with Gemini"
      tabIndex={-1}
      ref={focusOnce}
    >
      <h3>Send these results to Google?</h3>
      <ul className="evidence">
        {notes.map((note) => (
          <li key={note.text}>{note.text}</li>
        ))}
      </ul>
      <p>
        They are sent in short form: the movement, the leg, how many, and the rounded difference. Your
        video, body positions, name and goal are not sent. With a free key, Google may use what it
        gets to improve its products, and people may read it.
      </p>
      {state.name === "failed" && <p role="alert">{state.message}</p>}
      <label className="choice">
        <input
          type="checkbox"
          checked={agreed}
          disabled={state.name === "waiting"}
          onChange={(event) => setAgreed(event.target.checked)}
        />
        <span>I am 18 or older, and I agree to send these results.</span>
      </label>
      <div className="actions">
        <button disabled={!agreed || state.name === "waiting"} onClick={() => void ask()}>
          {state.name === "waiting" ? "Waiting for Gemini…" : "Send to Gemini"}
        </button>
        <button
          className="secondary"
          onClick={() => {
            work.current?.abort();
            setAgreed(false);
            setState({ name: "closed" });
          }}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
