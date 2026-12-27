import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Capabilities, getCapabilities, getTechniques, isSignInProblem, type ProfileUpdate, type UserApi } from "../../services/api";
import { openVideoFile, VideoFileError } from "../../shared/videoFile";
import { describeFocus, type Focus, MIN_PLIES, type Plie } from "../coach/feedback";
import { WORDS } from "../coach/movementFeedback";
import { canSpeak } from "../coach/speech";
import type { Movement } from "../motion/movements";
import type { Legs } from "../motion/plie";
import { CameraError, closeCamera, isLive, openCamera } from "./camera";
import { type CameraPhase, CameraStage, MAX_RECORDING_S } from "./CameraStage";
import { KeepVideo } from "./KeepVideo";
import { Measurements } from "./Measurements";
import { PracticeSetup } from "./PracticeSetup";
import { type Recording, startRecording } from "./recorder";

export const COUNTDOWN_S = 5;

type Source = "camera" | "upload";

type Phase =
  | { name: "setup" }
  | { name: "opening" }
  | { name: "checking" }
  | CameraPhase
  | {
      name: "review";
      url: string;
      video: Blob;
      source: Source;
      attemptId: string;
      save: "saving" | "saved" | "failed";
    }
  | { name: "finished" };

const onCamera = (phase: Phase): phase is CameraPhase =>
  ["ready", "countdown", "starting", "recording"].includes(phase.name);

interface Props {
  api: UserApi;
  /** Suggested on the Progress page. The dancer can still change it. */
  focus?: Focus | null;
  onSignedOut: (reason: string) => void;
}

export function PracticePage({ api, focus = null, onSignedOut }: Props) {
  const [phase, setPhase] = useState<Phase>({ name: "setup" });
  const [problem, setProblem] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [goal, setGoal] = useState(focus ? describeFocus(focus).goal : "");
  const [movement, setMovement] = useState<Movement>("plie");
  const [canExplain, setCanExplain] = useState(false);
  const [wantsCoach, setCoaching] = useState(false);
  const isPlie = movement === "plie";
  const coaching = wantsCoach && isPlie; // the live coach knows only pliés
  const [speaking, setSpeaking] = useState(false);
  const [measured, setMeasured] = useState<
    { attemptId: string; legs: Legs | null; plies: Plie[] }[]
  >([]);
  const [usedFocus, setUsedFocus] = useState(focus);
  const coachSettled = useRef(false);
  const onCoachSettled = useCallback((settled: boolean) => {
    coachSettled.current = settled;
  }, []);
  const [started, setStarted] = useState(false);
  const [attempts, setAttempts] = useState(0);
  // Unknown until loaded. Unknown means nothing is sent.
  const [limits, setLimits] = useState<Capabilities["video"] | null>(null);
  const [keep, setKeep] = useState(false);
  const [keepResults, setKeepResults] = useState(false);
  const [goals, setGoals] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [savingResults, setSavingResults] = useState(false);
  const [finishing, setFinishing] = useState(false);

  // Things that must be released on leaving, whatever phase the page is in.
  const held = useRef<{
    open: boolean;
    stream: MediaStream | null;
    recording: Recording | null;
    attemptId: string | null;
    sessionId: string | null;
    /** The session being created. Kept after a failure, when it may exist already. */
    creating: { key: string; goal: string | null; movement: Movement } | null;
    url: string | null;
    timer: number | undefined;
  }>({
    open: false,
    stream: null,
    recording: null,
    attemptId: null,
    sessionId: null,
    creating: null,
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

  useEffect(() => {
    let current = true;
    Promise.all([getCapabilities(), api.getProfile()]).then(
      ([capabilities, profile]) => {
        if (!current) return;
        setLimits(capabilities.video);
        setCanExplain(capabilities.coach.explanations);
        setGoals(profile.goals);
        setKeep(capabilities.video.storage && profile.keep_raw_video);
        setKeepResults(profile.keep_derived_data);
        setSpeaking(profile.spoken_cues && canSpeak());
      },
      () => {
        if (current) setProblem("Your settings could not be loaded. Nothing will be saved except your attempts.");
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  /** Show the problem and return to a phase the dancer can continue from. */
  const fail = (error: unknown, next: Phase) => {
    if (isSignInProblem(error)) {
      onSignedOut(error.message);
      return;
    }
    const known = error instanceof ApiError || error instanceof CameraError || error instanceof VideoFileError;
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

  const saveAttempt = async (shown: Omit<Extract<Phase, { name: "review" }>, "name" | "save">) => {
    const { attemptId } = shown;
    setPhase({ name: "review", ...shown, save: "saving" });
    try {
      await api.completeAttempt(attemptId);
      if (!held.current.open) return;
      setProblem("");
      setAttempts((n) => n + 1);
      setPhase({ name: "review", ...shown, save: "saved" });
    } catch (error) {
      // The video is still in memory, so keep showing it.
      if (held.current.open) fail(error, { name: "review", ...shown, save: "failed" });
    }
  };

  /**
   * If the answer to a start or a discard was lost, the server still has an attempt
   * in progress that this page is not using. Discard it, then try once more.
   */
  const withoutLeftOver = async <T,>(sessionId: string, action: () => Promise<T>) => {
    try {
      return await action();
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "ATTEMPT_IN_PROGRESS") throw error;
      for (const attempt of (await api.listAttempts(sessionId)).items) {
        if (attempt.status === "in_progress") await api.discardAttempt(attempt.id);
      }
      return action();
    }
  };

  const startAttempt = async (source: Source) => {
    if (!held.current.sessionId) {
      const technique = (await getTechniques()).items.find((t) => t.slug === movement);
      const wanted = goal.trim() || null;
      // Trying again repeats the key. A changed goal or movement is a new request, so it needs a new one.
      if (held.current.creating?.goal !== wanted || held.current.creating.movement !== movement) {
        held.current.creating = { key: crypto.randomUUID(), goal: wanted, movement };
      }
      const session = await api.createSession(
        { mode: "technique_lab", technique_id: technique?.id, goal: wanted },
        held.current.creating.key,
      );
      held.current.sessionId = session.id;
      held.current.creating = null;
      setStarted(true);
    }
    const { sessionId } = held.current;
    const attempt = await withoutLeftOver(sessionId, () => api.startAttempt(sessionId, source));
    held.current.attemptId = attempt.id;
    return attempt;
  };

  const takeFile = async (file: File | undefined) => {
    if (!file || !limits) return;
    setProblem("");
    forgetVideo();
    setPhase({ name: "checking" });
    try {
      const url = await openVideoFile(file, limits);
      if (!held.current.open) {
        URL.revokeObjectURL(url);
        return;
      }
      held.current.url = url;
      const attempt = await startAttempt("upload");
      if (!held.current.open) {
        abandonAttempt();
        return;
      }
      held.current.attemptId = null;
      await saveAttempt({ attemptId: attempt.id, url, video: file, source: "upload" });
    } catch (error) {
      if (!held.current.open) return;
      forgetVideo();
      fail(error, { name: "setup" });
    }
  };

  const changeChoice = async (change: Pick<ProfileUpdate, "keep_raw_video" | "keep_derived_data" | "spoken_cues">) => {
    setBusy(true);
    setProblem("");
    try {
      const profile = await api.updateProfile(change);
      if (!held.current.open) return;
      if ("keep_raw_video" in change) setKeep(profile.keep_raw_video);
      if ("spoken_cues" in change) setSpeaking(profile.spoken_cues);
      if ("keep_derived_data" in change) setKeepResults(profile.keep_derived_data);
    } catch (error) {
      if (held.current.open) fail(error, phase);
    } finally {
      setBusy(false);
    }
  };

  const recordAttempt = async () => {
    setPhase({ name: "starting" });
    try {
      const attempt = await startAttempt("camera");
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
      await saveAttempt({ attemptId: attempt.id, url: held.current.url, video, source: "camera" });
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
      // Wait at the first number, or the first pliés would not be counted.
      if (coaching && left === COUNTDOWN_S && !coachSettled.current) return;
      left -= 1;
      if (left > 0) {
        setPhase({ name: "countdown", left });
      } else {
        window.clearInterval(held.current.timer);
        void recordAttempt();
      }
    }, 1000);
  };

  /** The last attempt with enough pliés, seen from the same side. */
  const previousTo = (attemptId: string) => {
    const legs = measured.find((m) => m.attemptId === attemptId)?.legs;
    return measured.findLast(
      (m) => m.attemptId !== attemptId && m.legs === legs && m.plies.length >= MIN_PLIES,
    )?.plies;
  };

  const backToReady = () => {
    abandonAttempt();
    setPhase({ name: "ready" });
  };

  const backToSetup = () => {
    setProblem("");
    forgetVideo();
    setPhase({ name: "setup" });
  };

  const finish = async () => {
    // The camera goes off at once, however long the server takes.
    closeCamera(held.current.stream);
    held.current.stream = null;
    setStream(null);
    const before: Phase = phase.name === "review" ? phase : { name: "setup" };
    setPhase(before);
    setProblem("");
    setBusy(true);
    setFinishing(true);
    try {
      const { sessionId } = held.current;
      if (sessionId) await withoutLeftOver(sessionId, () => api.completeSession(sessionId));
      if (!held.current.open) return;
      held.current.sessionId = null;
      forgetVideo();
      setPhase({ name: "finished" });
    } catch (error) {
      if (held.current.open) fail(error, before);
    } finally {
      setBusy(false);
      setFinishing(false);
    }
  };

  // Following another link to this page must not lose a recording, so the page stays
  // and only takes over the suggestion, if practice has not started.
  if (focus !== usedFocus) {
    setUsedFocus(focus);
    if (focus && phase.name === "setup" && !started) {
      setGoal(describeFocus(focus).goal);
      setMovement("plie"); // suggestions come from saved pliés
    }
  }

  return (
    <main>
      <h1>Practice a {WORDS[movement].name}</h1>
      <p>
        {keep
          ? "Videos you record or choose are sent to the server and kept until you delete them."
          : "Your video stays in this browser tab. It is not uploaded, and it is gone when you leave."}
      </p>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}

      {phase.name === "setup" && (
        <PracticeSetup
          movement={movement}
          onMovement={setMovement}
          goal={goal}
          onGoal={setGoal}
          goals={goals}
          limits={limits}
          started={started}
          busy={busy}
          coaching={coaching}
          onCoaching={setCoaching}
          choices={{ keep_raw_video: keep, keep_derived_data: keepResults, spoken_cues: speaking }}
          onChoice={(change) => void changeChoice(change)}
          onCamera={() => void turnOnCamera()}
          onFile={(file) => void takeFile(file)}
          onFinish={() => void finish()}
        />
      )}

      {finishing && <p role="status">Finishing…</p>}

      {phase.name === "opening" && (
        <p role="status">Waiting for the camera. Your browser may ask for permission.</p>
      )}

      {phase.name === "checking" && <p role="status">Checking the video…</p>}

      {onCamera(phase) && (
        <section aria-label="Camera">
          <CameraStage
            phase={phase}
            stream={stream}
            coaching={coaching}
            goal={goal.trim() || null}
            speaking={speaking}
            onCoachSettled={onCoachSettled}
          />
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
                {coaching && canSpeak() && (
                  <button className="secondary" onClick={() => setSpeaking(!speaking)}>
                    {speaking ? "Mute the voice" : "Turn on the voice"}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {phase.name === "review" && (
        <section aria-label="Review">
          <h2>Watch it back</h2>
          <Measurements
            key={phase.url}
            api={api}
            movement={movement}
            url={phase.url}
            maxSeconds={limits?.max_seconds ?? MAX_RECORDING_S}
            goal={goal.trim() || null}
            attemptId={phase.attemptId}
            attemptSaved={phase.save === "saved"}
            previous={previousTo(phase.attemptId)}
            keepResults={keepResults}
            canExplain={canExplain}
            onMeasured={(legs, plies) =>
              setMeasured((all) => [...all, { attemptId: phase.attemptId, legs, plies }])
            }
            onSaving={setSavingResults}
            onSignedOut={onSignedOut}
          />
          {phase.source === "camera" && (
            <p className="detail">
              This is how others see you, so left and right are swapped compared with the preview.
              The camera stays on until you finish.
            </p>
          )}
          {phase.save === "saving" && <p role="status">Saving the attempt…</p>}
          {phase.save === "saved" && (
            <p role="status">
              Attempt {attempts} noted{keep ? "." : ", without its video."}
            </p>
          )}
          {phase.save === "saved" && keep && (
            <KeepVideo
              key={phase.attemptId}
              api={api}
              attemptId={phase.attemptId}
              video={phase.video}
              onBusy={setBusy}
            />
          )}
          <div className="actions">
            {phase.save === "failed" ? (
              <button onClick={() => void saveAttempt(phase)}>
                Save attempt again
              </button>
            ) : (
              <>
                {phase.source === "camera" ? (
                  <button disabled={busy || savingResults || phase.save === "saving"} onClick={startCountdown}>
                    Record again
                  </button>
                ) : (
                  <button disabled={busy || savingResults || phase.save === "saving"} onClick={backToSetup}>
                    Another attempt
                  </button>
                )}
                <button
                  className="secondary"
                  disabled={busy || savingResults || phase.save === "saving"}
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
            {attempts === 1 ? "1 attempt" : `${attempts} attempts`} noted. The camera is off, and the
            videos are gone from this browser.
          </p>
          <a className="button" href="#/sessions">
            See past sessions
          </a>
        </section>
      )}
    </main>
  );
}
