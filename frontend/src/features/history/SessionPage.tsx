import { useCallback, useState } from "react";
import { type AttemptDetail, getTechniques, isSignInProblem, type SavedAnalysis, type UserApi } from "../../services/api";
import { ConfirmDelete } from "../../shared/ConfirmDelete";
import { LoadStatus } from "../../shared/LoadStatus";
import { describe, useLoad } from "../../shared/useLoad";
import { PlieFeedback } from "../coach/PlieFeedback";
import { PlieNotes, PlieTable } from "../results/PlieResults";
import { fromSaved } from "../results/saved";
import { KeptVideo } from "./KeptVideo";
import { count, formatDate, sessionTitle, STATUSES } from "./labels";

interface Props {
  api: UserApi;
  sessionId: string;
  onSignedOut: (reason: string) => void;
}

const SOURCES: Record<AttemptDetail["input_source"], string> = {
  camera: "Recorded with the camera",
  upload: "Chosen from the device",
};
const ATTEMPT_STATUSES: Record<AttemptDetail["status"], string> = {
  in_progress: "Not finished",
  completed: "Finished",
  discarded: "Discarded",
};

export function SessionPage({ api, sessionId, onSignedOut }: Props) {
  const load = useCallback(async () => {
    const [session, attempts, techniques] = await Promise.all([
      api.getSession(sessionId),
      api.listAttempts(sessionId),
      getTechniques(),
    ]);
    return { session, attempts: attempts.items, techniques: techniques.items };
  }, [api, sessionId]);
  const { state, retry } = useLoad(load, onSignedOut);
  const [closing, setClosing] = useState(false);
  const [problem, setProblem] = useState("");

  /** For sessions left open by a crash or a closed browser. */
  const close = async (attempts: AttemptDetail[]) => {
    setClosing(true);
    setProblem("");
    try {
      for (const attempt of attempts) {
        if (attempt.status === "in_progress") await api.discardAttempt(attempt.id);
      }
      await api.completeSession(sessionId);
      retry();
    } catch (error) {
      if (isSignInProblem(error)) onSignedOut(error.message);
      else setProblem(describe(error));
    } finally {
      setClosing(false);
    }
  };

  const all = state.phase === "ready" ? state.data.attempts : [];
  const results = all.filter((a) => a.analysis).length;
  const parts = [
    "The session",
    count(all.length, "attempt"),
    ...(results ? [count(results, "saved result")] : []),
  ];
  const last = count(all.filter((a) => a.video).length, "kept video");

  return (
    <main>
      <p>
        <a href="#/sessions">All past sessions</a>
      </p>
      {state.phase !== "ready" && <h1>Session</h1>}
      <LoadStatus state={state} retry={retry} />
      {state.phase === "ready" && (
        <>
          <h1>{sessionTitle(state.data.session, state.data.techniques)}</h1>
          <p>
            {formatDate(state.data.session.created_at)} · {STATUSES[state.data.session.status]}
          </p>
          {state.data.session.goal && <p>Goal: {state.data.session.goal}</p>}
          {problem && <p role="alert">{problem}</p>}
          {["created", "active"].includes(state.data.session.status) && (
            <section aria-label="Not finished" className="notice">
              <p>This session was never finished. An attempt still in progress will be discarded.</p>
              <button disabled={closing} onClick={() => void close(state.data.attempts)}>
                {closing ? "Finishing…" : "Finish this session"}
              </button>
            </section>
          )}
          <section aria-labelledby="attempts">
            <h2 id="attempts">Attempts</h2>
            {state.data.attempts.length === 0 && <p>No attempts were made.</p>}
            <ul className="history">
              {state.data.attempts.map((attempt) => (
                <li key={attempt.id}>
                  <h3>Attempt {attempt.ordinal}</h3>
                  <p className="detail">
                    {SOURCES[attempt.input_source]} · {ATTEMPT_STATUSES[attempt.status]}
                  </p>
                  {attempt.video && (
                    <KeptVideo
                      key={attempt.video.id}
                      api={api}
                      video={attempt.video}
                      onDeleted={retry}
                    />
                  )}
                  {attempt.analysis && (
                    <SavedPlies
                      api={api}
                      analysis={attempt.analysis}
                      goal={state.data.session.goal}
                      onDeleted={retry}
                    />
                  )}
                </li>
              ))}
            </ul>
            {results > 0 && <PlieNotes />}
          </section>
          <section aria-labelledby="delete">
            <h2 id="delete">Delete this session</h2>
            <ConfirmDelete
              label="Delete session"
              warning={`${parts.join(", ")} and ${last} will be deleted.`}
              onConfirm={async () => {
                await api.deleteSession(sessionId);
                window.location.hash = "#/sessions";
              }}
            />
          </section>
        </>
      )}
    </main>
  );
}

function SavedPlies({
  api,
  analysis,
  goal,
  onDeleted,
}: {
  api: UserApi;
  analysis: SavedAnalysis;
  goal: string | null;
  onDeleted: () => void;
}) {
  const saved = fromSaved(analysis);
  return (
    <>
      <PlieTable heading="h4" {...saved} />
      <PlieFeedback heading="h4" plies={saved.repetitions} goal={goal} />
      <p className="detail">
        Measured in your browser on {formatDate(analysis.created_at)}, with version{" "}
        {analysis.engine_version} of the plié calculations.
      </p>
      <div className="actions">
        <ConfirmDelete
          label="Delete measurements"
          warning="These measurements will be deleted from the server. The attempt stays in your history."
          onConfirm={async () => {
            await api.deleteAnalysis(analysis.id);
            onDeleted();
          }}
        />
      </div>
    </>
  );
}
