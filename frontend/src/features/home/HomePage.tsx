import { useEffect, useState } from "react";
import {
  ApiError,
  getCapabilities,
  getReadiness,
  getTechniques,
  type PracticeMode,
  type Technique,
} from "../../services/api";

const MODE_LINKS: Partial<Record<PracticeMode["id"], string>> = {
  technique_lab: "#/practice",
  performance_review: "#/review",
  reference_comparison: "#/compare",
  progress_review: "#/progress",
};

const MODE_DESCRIPTIONS: Record<PracticeMode["id"], string> = {
  technique_lab: "Practice one movement at a time: plié, relevé, tendu, retiré or grand battement.",
  performance_review: "Look back over a video with several movements, part by part.",
  reference_comparison: "See how your movement differs from a reference.",
  progress_review: "Follow your own practice over time.",
};

type State =
  | { phase: "loading" }
  | { phase: "failed"; error: ApiError }
  | { phase: "ready"; modes: PracticeMode[]; techniques: Technique[] };

async function load(signal: AbortSignal): Promise<State> {
  try {
    const [, capabilities, techniques] = await Promise.all([
      getReadiness(signal),
      getCapabilities(signal),
      getTechniques(signal),
    ]);
    return { phase: "ready", modes: capabilities.practice_modes, techniques: techniques.items };
  } catch (error) {
    if (error instanceof ApiError) return { phase: "failed", error };
    throw error;
  }
}

export function HomePage() {
  const [state, setState] = useState<State>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setState(next);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) console.error(error);
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    setState({ phase: "loading" });
    setAttempt((n) => n + 1);
  };

  return (
    <main>
      <header>
        <h1>Ballet Lab</h1>
        <p>Practice, see what happened, and choose what to work on next.</p>
      </header>

      {state.phase === "loading" && <p role="status">Connecting…</p>}

      {state.phase === "failed" && (
        <section role="alert" className="notice">
          <h2>Ballet Lab is not ready</h2>
          <p>{state.error.message}</p>
          {state.error.requestId && <p className="detail">Request ID: {state.error.requestId}</p>}
          {state.error.retryable && <button onClick={retry}>Try again</button>}
        </section>
      )}

      {state.phase === "ready" && (
        <>
          <section aria-labelledby="record">
            <h2 id="record">Record a practice</h2>
            <p>
              Film one movement a few times. The coach counts and measures it on your device, tells
              you what was steady and what varied, and suggests one thing to try next.
            </p>
            <a className="button" href="#/practice">
              Open the camera screen
            </a>
            <p className="more">
              <a href="#/sessions">Past sessions</a> <a href="#/settings">Settings</a>
            </p>
          </section>
          <section aria-labelledby="modes">
            <h2 id="modes">Practice modes</h2>
            <ul className="modes">
              {state.modes.map((mode) => (
                <li key={mode.id}>
                  <h3>
                    {mode.available && MODE_LINKS[mode.id] ? (
                      <a href={MODE_LINKS[mode.id]}>{mode.name}</a>
                    ) : (
                      mode.name
                    )}
                  </h3>
                  <p>{MODE_DESCRIPTIONS[mode.id]}</p>
                  <p className="detail">{mode.available ? "Available" : "Not built yet"}</p>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="techniques">
            <h2 id="techniques">Techniques</h2>
            <ul className="techniques">
              {state.techniques.map((technique) => (
                <li key={technique.id}>
                  <span>{technique.name}</span>
                  <span className="detail">{technique.status}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
