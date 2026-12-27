import { useEffect, useRef, useState } from "react";
import type { UserApi, Video } from "../../services/api";
import { ConfirmDelete } from "../../shared/ConfirmDelete";
import { describe } from "../../shared/useLoad";

interface Props {
  api: UserApi;
  video: Video;
  onDeleted: () => void;
}

/**
 * A video is private, so it needs the sign-in token, which a plain <video src>
 * cannot send. It is therefore fetched first, and only when asked for.
 */
export function KeptVideo({ api, video, onDeleted }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const held = useRef<{ controller: AbortController | null; url: string | null }>({
    controller: null,
    url: null,
  });

  useEffect(() => {
    const things = held.current;
    return () => {
      things.controller?.abort();
      if (things.url) URL.revokeObjectURL(things.url);
    };
  }, []);

  const watch = async () => {
    const controller = new AbortController();
    held.current.controller = controller;
    setLoading(true);
    setProblem("");
    try {
      const content = await api.getVideo(video.id, controller.signal);
      if (controller.signal.aborted) return;
      held.current.url = URL.createObjectURL(content);
      setUrl(held.current.url);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(describe(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const seconds = Math.round((video.duration_ms ?? 0) / 1000);
  const megabytes = (video.size_bytes / 1_000_000).toFixed(1);

  return (
    <div>
      <p className="detail">
        Kept video: {seconds} s, {megabytes} MB
      </p>
      {url && (
        <div className="stage">
          <video src={url} controls playsInline aria-label="Kept video" />
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="actions">
        {!url && (
          <button disabled={loading} onClick={() => void watch()}>
            {loading ? "Loading video…" : "Watch video"}
          </button>
        )}
        <ConfirmDelete
          label="Delete video"
          warning="The video will be deleted from the server. The attempt and any saved measurements stay in your history."
          onConfirm={async () => {
            await api.deleteVideo(video.id);
            onDeleted();
          }}
        />
      </div>
    </div>
  );
}
