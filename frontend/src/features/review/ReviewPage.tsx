import { useEffect, useRef, useState } from "react";
import { type Capabilities, getCapabilities, type UserApi } from "../../services/api";
import { divideVideo, type Part } from "../motion/parts";
import { coverage } from "../motion/poses";
import { VideoReview } from "../results/VideoReview";
import { ACCEPTED_TYPES, openVideoFile, VideoFileError } from "../../shared/videoFile";
import { Sequence } from "./Sequence";

interface Props {
  api: UserApi;
  onSignedOut: (reason: string) => void;
}

/** Looks back over a video with several movements. Nothing is saved. */
export function ReviewPage({ api, onSignedOut }: Props) {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const held = useRef<{ open: boolean; url: string | null }>({ open: false, url: null });

  useEffect(() => {
    const things = held.current;
    things.open = true;
    getCapabilities().then(
      (found) => {
        if (things.open) setCapabilities(found);
      },
      () => {
        if (things.open) setProblem("The server could not be reached. Reload the page.");
      },
    );
    return () => {
      things.open = false;
      if (things.url) URL.revokeObjectURL(things.url);
      things.url = null;
    };
  }, []);

  const limits = capabilities?.video;
  const choose = async (file: File | undefined) => {
    if (!file || !limits) return;
    setProblem("");
    setChecking(true);
    try {
      const opened = await openVideoFile(file, limits);
      if (!held.current.open) {
        URL.revokeObjectURL(opened);
        return;
      }
      if (held.current.url) URL.revokeObjectURL(held.current.url);
      held.current.url = opened;
      setUrl(opened);
    } catch (error) {
      if (!held.current.open) return;
      setProblem(error instanceof VideoFileError ? error.message : "Something went wrong.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <main>
      <h1>Performance Review</h1>
      <p>
        Choose a video with several movements, such as an exercise or part of a dance. It stays in
        this browser tab, and nothing about it is saved.
      </p>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
      <section aria-label="Video">
        <label className="button file">
          {url ? "Choose another video" : "Choose a video"}
          <input
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            disabled={!limits || checking}
            onChange={(event) => {
              void choose(event.target.files?.[0]);
              event.target.value = ""; // so the same file can be chosen again
            }}
          />
        </label>
        {checking && <p role="status">Checking the video…</p>}
        <p className="detail">
          {limits && `Up to ${limits.max_seconds} seconds. `}The app looks for pliés, relevés, tendus,
          retirés and grands battements, with one dancer and the whole body in the picture. It does
          not know other steps, such as turns, jumps and arabesques, and shows them as not recognized.
        </p>
      </section>
      {url && limits && (
        <section aria-label="Review">
          <VideoReview<Part[]>
            key={url}
            url={url}
            maxSeconds={limits.max_seconds}
            action="Review this video"
            explanation="This finds your body positions and the movements it knows, on your device. It takes about as long as the video, and loads about 20 MB the first time."
            failure="The video could not be reviewed."
            analyse={divideVideo}
          >
            {({ analysis, poses, seek }) =>
              coverage(poses).body > 0 && (
                <Sequence
                  parts={analysis}
                  poses={poses}
                  onSeek={seek}
                  api={api}
                  canExplain={capabilities.coach.explanations}
                  onSignedOut={onSignedOut}
                />
              )
            }
          </VideoReview>
        </section>
      )}
    </main>
  );
}
