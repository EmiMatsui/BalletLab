import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getTechniques, type UserApi } from "../../services/api";
import { CameraError, closeCamera, isLive, openCamera } from "./camera";
import { type Recording, startRecording } from "./recorder";

export const COUNTDOWN_S = 5;
/** Keeps the video, which lives in memory, to a bounded size. */
export const MAX_RECORDING_S = 60;

type Phase =
  | { name: "setup" }
  | { name: "opening" }
  | { name: "ready" }
  | { name: "countdown"; left: number }
  | { name: "starting" }
  | { name: "recording"; seconds: number }
  | { name: "review"; url: string; attemptId: string; save: "saving" | "saved" | "failed" }
  | { name: "finished" };

interface Props {
  api: UserApi;
  onSignedOut: (reason: string) => void;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function PracticePage({ api, onSignedOut }: Props) {
  const [phase, setPhase] = useState<Phase>({ name: "setup" });
  const [problem, setProblem] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [goal, setGoal] = useState("");
  const [attempts, setAttempts] = useState(0);

  // Things that must be released on leaving, whatever phase the page is in.
  const held = useRef<{
    open: boolean;
    stream: MediaStream | null;
    recording: Recording | null;
    attemptId: string | null;
    sessionId: string | null;
    url: string | null;
    timer: number | undefined;
  }>({
    open: false,
    stream: null,
    recording: null,
    attemptId: null,
    sessionId: null,
    url: null,
    timer: undefined,
  });

  const forgetVideo = () => {
    if (held.current.url) URL.revokeObjectURL(held.current.url);
    held.current.url = null;
  };

  const abandonAttempt = useCallback(() => {
    const { attemptId, recording } = held.current;
    window.clearInterval(held.current.timer);
    held.current.recording = null;
    held.current.attemptId = null;
    recording?.cancel();
    // Best effort: the page may be closing, so there is nobody to tell.
    if (attemptId) api.discardAttempt(attemptId).catch(() => undefined);
  }, [api]);

  useEffect(() => {
    const things = held.current;
    things.open = true;
    window.addEventListener("pagehide", abandonAttempt);
    return () => {
      things.open = false;
      window.removeEventListener("pagehide", abandonAttempt);
      abandonAttempt();
      closeCamera(things.stream);
      if (things.url) URL.revokeObjectURL(things.url);
      things.stream = null;
      things.url = null;
    };
  }, [abandonAttempt]);

  /** Show the problem and return to a phase the dancer can continue from. */
  const fail = (error: unknown, next: Phase) => {
    if (error instanceof ApiError && ["TOKEN_EXPIRED", "INVALID_TOKEN"].includes(error.code)) {
      onSignedOut(error.message);
      return;
    }
    const known = error instanceof ApiError || error instanceof CameraError;
    setProblem(known ? error.message : "Something went wrong. Try again.");
    setPhase(next);
  };

  const turnOnCamera = async () => {
    setProblem("");
    setPhase({ name: "opening" });
    try {
      const opened = await openCamera();
      if (!held.current.open) {
        closeCamera(opened); // left the page while the permission question was open
        return;
      }
      held.current.stream = opened;
      setStream(opened);
      setPhase({ name: "ready" });
      opened.getVideoTracks()[0]?.addEventListener("ended", () => {
        // While recording, the recorder ends by itself and keeps what it has.
        if (!held.current.open || held.current.recording || held.current.stream !== opened) return;
        window.clearInterval(held.current.timer);
        setProblem("The camera was disconnected.");
        setPhase((now) => (now.name === "review" ? now : { name: "setup" }));
      });
    } catch (error) {
      if (held.current.open) fail(error, { name: "setup" });
    }
  };

  const saveAttempt = async (attemptId: string, url: string) => {
    setPhase({ name: "review", url, attemptId, save: "saving" });
    try {
      await api.completeAttempt(attemptId);
      if (!held.current.open) return;
      setProblem("");
      setAttempts((n) => n + 1);
      setPhase({ name: "review", url, attemptId, save: "saved" });
    } catch (error) {
      // The video is still in memory, so keep showing it.
      if (held.current.open) fail(error, { name: "review", url, attemptId, save: "failed" });
    }
  };

  const recordAttempt = async () => {
    setPhase({ name: "starting" });
    try {
      if (!held.current.sessionId) {
        const plie = (await getTechniques()).items.find((t) => t.slug === "plie");
        const session = await api.createSession({
          mode: "technique_lab",
          technique_id: plie?.id,
          goal: goal.trim() || null,
        });
        held.current.sessionId = session.id;
      }
      const attempt = await api.startAttempt(held.current.sessionId);
      held.current.attemptId = attempt.id;
      if (!held.current.open || !isLive(held.current.stream) || !held.current.stream) {
        abandonAttempt();
        if (held.current.open) {
          fail(new CameraError("The camera was disconnected."), { name: "setup" });
        }
        return;
      }

      const recording = startRecording(held.current.stream);
      held.current.recording = recording;
      const startedAt = performance.now();
      setPhase({ name: "recording", seconds: 0 });
      held.current.timer = window.setInterval(() => {
        const seconds = Math.floor((performance.now() - startedAt) / 1000);
        if (seconds >= MAX_RECORDING_S) recording.stop();
        else setPhase((now) => (now.name === "recording" ? { ...now, seconds } : now));
      }, 250);

      const video = await recording.finished;
      if (held.current.recording !== recording) return; // discarded, or left the page
      window.clearInterval(held.current.timer);
      if (!video) {
        abandonAttempt();
        fail(new CameraError("No video was captured. Try again."), {
          name: isLive(held.current.stream) ? "ready" : "setup",
        });
        return;
      }
      held.current.recording = null;
      held.current.attemptId = null;
      held.current.url = URL.createObjectURL(video);
      await saveAttempt(attempt.id, held.current.url);
    } catch (error) {
      abandonAttempt();
      if (held.current.open) fail(error, { name: "ready" });
    }
  };

  const startCountdown = () => {
    setProblem("");
    forgetVideo();
    if (!isLive(held.current.stream)) {
      void turnOnCamera();
      return;
    }
    let left = COUNTDOWN_S;
    setPhase({ name: "countdown", left });
    held.current.timer = window.setInterval(() => {
      left -= 1;
      if (left > 0) {
        setPhase({ name: "countdown", left });
      } else {
        window.clearInterval(held.current.timer);
        void recordAttempt();
      }
    }, 1000);
  };

  const backToReady = () => {
    abandonAttempt();
    setPhase({ name: "ready" });
  };

  const finish = async () => {
    const before = phase;
    setProblem("");
    try {
      if (held.current.sessionId) await api.completeSession(held.current.sessionId);
      if (!held.current.open) return;
      held.current.sessionId = null;
      closeCamera(held.current.stream);
      held.current.stream = null;
      setStream(null);
      forgetVideo();
      setPhase({ name: "finished" });
    } catch (error) {
      if (held.current.open) fail(error, before);
    }
  };

  const showPreview = ["ready", "countdown", "starting", "recording"].includes(phase.name);

  return (
    <main>
      <p>
        <a href="#/">Back to home</a>
      </p>
      <h1>Record a plié</h1>
      <p>Your video stays in this browser tab. It is not uploaded, and it is gone when you leave.</p>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}

      {phase.name === "setup" && (
        <section aria-label="Set up">
          <label htmlFor="goal">What do you want to work on? (optional)</label>
          <input
            id="goal"
            maxLength={200}
            value={goal}
            disabled={attempts > 0}
            onChange={(event) => setGoal(event.target.value)}
          />
          <p>Place the camera so your whole body, from head to feet, is in the picture.</p>
          <div className="actions">
            <button onClick={() => void turnOnCamera()}>Turn on camera</button>
            {attempts > 0 && (
              <button className="secondary" onClick={() => void finish()}>
                Finish practice
              </button>
            )}
          </div>
        </section>
      )}

      {phase.name === "opening" && (
        <p role="status">Waiting for the camera. Your browser may ask for permission.</p>
      )}

      {showPreview && (
        <section aria-label="Camera">
          <div className="stage">
            <video
              className="mirrored"
              aria-label="Live camera preview, shown as a mirror"
              autoPlay
              muted
              playsInline
              ref={(element) => {
                if (element && element.srcObject !== stream) element.srcObject = stream;
              }}
            />
            {phase.name === "countdown" && (
              <p className="countdown" role="status" aria-label={`Recording in ${phase.left}`}>
                {phase.left}
              </p>
            )}
            {phase.name === "recording" && (
              <p className="recording">
                ● Recording <span role="timer">{clock(phase.seconds)}</span> of{" "}
                {clock(MAX_RECORDING_S)}
              </p>
            )}
          </div>
          <div className="actions">
            {phase.name === "ready" && (
              <>
                <button onClick={startCountdown}>Start recording</button>
                <button className="secondary" onClick={() => void finish()}>
                  Finish practice
                </button>
              </>
            )}
            {phase.name === "countdown" && (
              <button autoFocus onClick={backToReady}>
                Cancel
              </button>
            )}
            {phase.name === "starting" && <p role="status">Starting…</p>}
            {phase.name === "recording" && (
              <>
                <button autoFocus onClick={() => held.current.recording?.stop()}>
                  Stop
                </button>
                <button className="secondary" onClick={backToReady}>
                  Discard
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {phase.name === "review" && (
        <section aria-label="Review">
          <h2>Watch it back</h2>
          <div className="stage">
            <video src={phase.url} controls playsInline aria-label="Your recording" />
          </div>
          <p className="detail">
            This is how others see you, so left and right are swapped compared with the preview. The
            camera stays on until you finish.
          </p>
          {phase.save === "saving" && <p role="status">Saving the attempt…</p>}
          {phase.save === "saved" && <p role="status">Attempt {attempts} noted, without its video.</p>}
          <div className="actions">
            {phase.save === "failed" ? (
              <button onClick={() => void saveAttempt(phase.attemptId, phase.url)}>
                Save attempt again
              </button>
            ) : (
              <>
                <button disabled={phase.save === "saving"} onClick={startCountdown}>
                  Record again
                </button>
                <button
                  className="secondary"
                  disabled={phase.save === "saving"}
                  onClick={() => void finish()}
                >
                  Finish practice
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {phase.name === "finished" && (
        <section aria-label="Finished">
          <h2>Practice finished</h2>
          <p role="status">
            {attempts === 1 ? "1 attempt" : `${attempts} attempts`} recorded. The camera is off and
            the videos are gone.
          </p>
          <a className="button" href="#/">
            Back to home
          </a>
        </section>
      )}
    </main>
  );
}
