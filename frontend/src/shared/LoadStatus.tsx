import type { Loaded } from "./useLoad";

/** What to show while data is on its way, or when it did not arrive. */
export function LoadStatus({ state, retry }: { state: Loaded<unknown>; retry: () => void }) {
  if (state.phase === "loading") return <p role="status">Loading…</p>;
  if (state.phase === "ready") return null;
  return (
    <div role="alert" className="notice">
      <p>{state.message}</p>
      <button onClick={retry}>Try again</button>
    </div>
  );
}
