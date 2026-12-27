import { useEffect, useState } from "react";
import { ApiError, type UserApi } from "../../services/api";
import type { PlieAnalysis } from "../motion/plie";
import { toResult } from "../results/saved";

type State = { name: "saving" } | { name: "saved" } | { name: "failed"; message: string };

interface Props {
  api: UserApi;
  attemptId: string;
  /** Must stay the same object, because a new one is saved again. */
  analysis: PlieAnalysis;
  /** True while a request is under way, so the page can hold its other buttons. */
  onBusy: (busy: boolean) => void;
}

/** Saves as soon as it appears, so render it only when the dancer has chosen to save. */
export function SaveResults({ api, attemptId, analysis, onBusy }: Props) {
  const [state, setState] = useState<State>({ name: "saving" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    const result = toResult(analysis);
    if (!result) return;
    const controller = new AbortController();
    const { signal } = controller;
    onBusy(true);
    api
      .saveAnalysis(attemptId, result, signal)
      .then(
        (): State => ({ name: "saved" }),
        (error: unknown): State => ({
          name: "failed",
          message: error instanceof ApiError ? error.message : "Something went wrong.",
        }),
      )
      .then((next) => {
        if (signal.aborted) return;
        setState(next);
        onBusy(false);
      });
    return () => {
      controller.abort();
      onBusy(false);
    };
  }, [api, attemptId, analysis, round, onBusy]);

  const retry = () => {
    setState({ name: "saving" });
    setRound((n) => n + 1);
  };

  switch (state.name) {
    case "saving":
      return <p role="status">Saving your measurements…</p>;
    case "saved":
      return (
        <p role="status">
          Your measurements are saved. You can see or delete them under Past sessions.
        </p>
      );
    case "failed":
      return (
        <div role="alert" className="notice">
          <p>Your measurements were not saved. {state.message}</p>
          <button onClick={retry}>Save again</button>
        </div>
      );
  }
}
