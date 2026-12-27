import { useCallback, useState } from "react";
import { getTechniques, isSignInProblem, type UserApi } from "../../services/api";
import { LoadStatus } from "../../shared/LoadStatus";
import { describe, useLoad } from "../../shared/useLoad";
import { count, formatDate, sessionTitle, STATUSES } from "./labels";

interface Props {
  api: UserApi;
  onSignedOut: (reason: string) => void;
}

export function SessionsPage({ api, onSignedOut }: Props) {
  const load = useCallback(async () => {
    const [page, techniques] = await Promise.all([api.listSessions(), getTechniques()]);
    return { sessions: page.items, next: page.next_cursor, techniques: techniques.items };
  }, [api]);
  const { state, setState, retry } = useLoad(load, onSignedOut);
  const [loadingMore, setLoadingMore] = useState(false);
  const [problem, setProblem] = useState("");

  const loadMore = async (cursor: string) => {
    setLoadingMore(true);
    setProblem("");
    try {
      const page = await api.listSessions(cursor);
      setState((now) =>
        now.phase === "ready"
          ? {
              ...now,
              data: {
                ...now.data,
                sessions: [...now.data.sessions, ...page.items],
                next: page.next_cursor,
              },
            }
          : now,
      );
    } catch (error) {
      if (isSignInProblem(error)) onSignedOut(error.message);
      else setProblem(describe(error));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <main>
      <h1>Past sessions</h1>
      <LoadStatus state={state} retry={retry} />
      {state.phase === "ready" && state.data.sessions.length === 0 && (
        <section aria-label="No sessions">
          <p>You have no sessions yet.</p>
          <a className="button" href="#/practice">
            Start practicing
          </a>
        </section>
      )}
      {state.phase === "ready" && state.data.sessions.length > 0 && (
        <>
          <ul className="history" aria-label="Sessions, newest first">
            {state.data.sessions.map((session) => (
              <li key={session.id}>
                <a href={`#/sessions/${session.id}`}>
                  {sessionTitle(session, state.data.techniques)}, {formatDate(session.created_at)}
                </a>
                {session.goal && <p>Goal: {session.goal}</p>}
                <p className="detail">
                  {STATUSES[session.status]} · {count(session.attempt_count, "attempt")} ·{" "}
                  {count(session.video_count, "kept video")}
                </p>
              </li>
            ))}
          </ul>
          {problem && <p role="alert">{problem}</p>}
          {state.data.next && (
            <button
              className="secondary"
              disabled={loadingMore}
              onClick={() => state.data.next && void loadMore(state.data.next)}
            >
              {loadingMore ? "Loading…" : "Show older sessions"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
