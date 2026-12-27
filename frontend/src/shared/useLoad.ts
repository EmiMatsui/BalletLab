import { useCallback, useEffect, useState } from "react";
import { ApiError, isSignInProblem } from "../services/api";

export type Loaded<T> =
  | { phase: "loading" }
  | { phase: "failed"; message: string }
  | { phase: "ready"; data: T };

/**
 * Loads data when a page opens. `load` and `onSignedOut` must be stable
 * (from useCallback), because a new function means "load again".
 */
export function useLoad<T>(load: () => Promise<T>, onSignedOut: (reason: string) => void) {
  const [state, setState] = useState<Loaded<T>>({ phase: "loading" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let current = true; // ignore answers that arrive after leaving
    load().then(
      (data) => {
        if (current) setState({ phase: "ready", data });
      },
      (error: unknown) => {
        if (!current) return;
        if (isSignInProblem(error)) onSignedOut(error.message);
        else setState({ phase: "failed", message: describe(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [load, onSignedOut, round]);

  const retry = useCallback(() => {
    setState({ phase: "loading" });
    setRound((n) => n + 1);
  }, []);

  return { state, setState, retry };
}

export function describe(error: unknown) {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}
