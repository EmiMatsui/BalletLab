import { useEffect, useState } from "react";
import { ApiError, type UserApi } from "../../services/api";
import { videoType } from "../../shared/videoFile";

type State =
  | { name: "sending" }
  | { name: "kept"; assetId: string }
  | { name: "deleting"; assetId: string }
  | { name: "deleted" }
  | { name: "failed"; message: string };

interface Props {
  api: UserApi;
  attemptId: string;
  video: Blob;
  /** True while a request is under way, so the page can hold its other buttons. */
  onBusy: (busy: boolean) => void;
}

/**
 * Sends one video as soon as it appears, so render it only when the dancer has
 * chosen to keep videos. Removing it from the page stops an unfinished upload.
 */
export function KeepVideo({ api, attemptId, video, onBusy }: Props) {
  const [state, setState] = useState<State>({ name: "sending" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const send = async (): Promise<State> => {
      const type = videoType(video);
      if (!type) return { name: "failed", message: "This kind of video cannot be kept." };
      const asset = await api.registerVideo(attemptId, type, video.size, signal);
      await api.sendVideo(asset.id, video, signal);
      return { name: "kept", assetId: asset.id };
    };
    onBusy(true);
    send()
      .catch((error: unknown): State => ({
        name: "failed",
        message: error instanceof ApiError ? error.message : "Something went wrong.",
      }))
      .then((next) => {
        if (signal.aborted) return;
        setState(next);
        onBusy(false);
      });
    return () => {
      controller.abort();
      onBusy(false);
    };
  }, [api, attemptId, video, round, onBusy]);

  const retry = () => {
    setState({ name: "sending" });
    setRound((n) => n + 1);
  };

  const remove = async (assetId: string) => {
    setState({ name: "deleting", assetId });
    onBusy(true);
    try {
      await api.deleteVideo(assetId);
      setState({ name: "deleted" });
    } catch {
      setState({ name: "kept", assetId });
    } finally {
      onBusy(false);
    }
  };

  switch (state.name) {
    case "sending":
      return <p role="status">Sending your video to the server…</p>;
    case "kept":
    case "deleting":
      return (
        <div>
          <p role="status">Your video is kept on the server.</p>
          <button
            className="secondary"
            disabled={state.name === "deleting"}
            onClick={() => void remove(state.assetId)}
          >
            Delete it from the server
          </button>
        </div>
      );
    case "deleted":
      return <p role="status">Your video was deleted from the server.</p>;
    case "failed":
      return (
        <div role="alert" className="notice">
          <p>The video was not kept. {state.message}</p>
          <button onClick={retry}>Send again</button>
        </div>
      );
  }
}
