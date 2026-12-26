import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Capabilities, getCapabilities, getTechniques, isSignInProblem, type ProfileUpdate, type UserApi } from "../../services/api";
import { describeFocus, type Focus, MIN_PLIES, type Plie } from "../coach/feedback";
import { LiveCoach } from "../coach/LiveCoach";
import { canSpeak } from "../coach/speech";
import { Explain } from "../coach/Explain";
import { noteMovement, WORDS } from "../coach/movementFeedback";
import { bothLegs, findMovements, type Movement, MOVEMENTS, plieReps, type Rep } from "../pose/movements";
import { MovementNotes, MovementResults } from "../pose/MovementResults";
import { VideoReview } from "../pose/VideoReview";
import { type Legs, SETTINGS } from "../pose/plie";
import { PoseReview } from "../pose/PoseReview";
import { toResult } from "../pose/saved";
import { CameraError, closeCamera, isLive, openCamera } from "./camera";
import { KeepVideo } from "./KeepVideo";
import { SaveResults } from "./SaveResults";
import { type Recording, startRecording } from "./recorder";
import { ACCEPTED_TYPES, openVideoFile, VideoFileError } from "./videoFile";

export const COUNTDOWN_S = 5;
/** Keeps a recording, which lives in memory, to a bounded size. */
export const MAX_RECORDING_S = 60;

type Source = "camera" | "upload";

type Phase =
  | { name: "setup" }
  | { name: "opening" }
  | { name: "checking" }
  | { name: "ready" }
  | { name: "countdown"; left: number }
  | { name: "starting" }
  | { name: "recording"; seconds: number }
  | {
      name: "review";
      url: string;
      video: Blob;
      source: Source;
      attemptId: string;
      save: "saving" | "saved" | "failed";
    }
  | { name: "finished" };

interface Props {
  api: UserApi;
  /** Suggested on the Progress page. The dancer can still change it. */
  focus?: Focus | null;
  onSignedOut: (reason: string) => void;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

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
  const preview = useRef<HTMLVideoElement>(null);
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

  const explain = (reps: Rep[]) =>
    canExplain && (
      <Explain
        api={api}
        notes={noteMovement(reps).map((note) => ({ ...note, movement }))}
        onSignedOut={onSignedOut}
      />
    );

  const showPreview = ["ready", "countdown", "starting", "recording"].includes(phase.name);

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
        <section aria-label="Set up">
          <label>
            Which movement?
            <select
              value={movement}
              disabled={started}
              onChange={(event) => setMovement(event.target.value as Movement)}
            >
              {MOVEMENTS.map((id) => (
                <option key={id} value={id}>
                  {WORDS[id].name.charAt(0).toUpperCase() + WORDS[id].name.slice(1)}
                </option>
              ))}
            </select>
          </label>
          {started && <p className="detail">Finish this practice to choose another movement.</p>}
          <label htmlFor="goal">What do you want to work on? (optional)</label>
          <input
            id="goal"
            list="goals"
            maxLength={200}
            value={goal}
            disabled={started}
            onChange={(event) => setGoal(event.target.value)}
          />
          <datalist id="goals">
            {goals.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
          {limits?.storage && (
            <label className="choice">
              <input
                type="checkbox"
                checked={keep}
                disabled={busy}
                onChange={(event) => void changeChoice({ keep_raw_video: event.target.checked })}
              />
              <span>
                Keep my videos on the server
                <span className="detail">
                  {" "}
                  Off means nothing is sent. Turning it off does not delete videos you already kept.
                </span>
              </span>
            </label>
          )}
          {limits && isPlie && (
            <label className="choice">
              <input
                type="checkbox"
                checked={keepResults}
                disabled={busy}
                onChange={(event) => void changeChoice({ keep_derived_data: event.target.checked })}
              />
              <span>
                Save my plié measurements
                <span className="detail">
                  {" "}
                  Saves the number of pliés, how far your knees bent, the times, and which legs were
                  measured. Not your video or body positions.
                </span>
              </span>
            </label>
          )}
          <h2>Record</h2>
          <p>Place the camera so your whole body, from head to feet, is in the picture.</p>
          {isPlie ? (
            <label className="choice">
              <input
                type="checkbox"
                checked={coaching}
                onChange={(event) => setCoaching(event.target.checked)}
              />
              <span>
                Coach me while I record
                <span className="detail">
                  {" "}
                  Counts your pliés and makes short remarks. It runs on this device, and loads about
                  20 MB the first time.
                </span>
              </span>
            </label>
          ) : (
            <p className="detail">
              {WORDS[movement].filming} You get feedback after recording. The live coach, saved
              measurements and progress work only with pliés so far.
            </p>
          )}
          {coaching && limits && canSpeak() && (
            <label className="choice">
              <input
                type="checkbox"
                checked={speaking}
                disabled={busy}
                onChange={(event) => void changeChoice({ spoken_cues: event.target.checked })}
              />
              <span>
                Say it out loud
                <span className="detail">
                  {" "}
                  Uses an English voice on this device. If there is none, remarks are only shown.
                </span>
              </span>
            </label>
          )}
          <button disabled={busy} onClick={() => void turnOnCamera()}>
            Turn on camera
          </button>
          <h2>Or choose a video</h2>
          {/* The browser's own file button follows the computer's language, so it is
              hidden and the label is the button. The keyboard still reaches the input. */}
          <label className="button file">
            Choose a video from this device
            <input
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              disabled={!limits || busy}
              onChange={(event) => void takeFile(event.target.files?.[0])}
            />
          </label>
          {limits && (
            <p className="detail">
              MP4, MOV or WebM, up to {limits.max_seconds} seconds and{" "}
              {Math.floor(limits.max_bytes / 1_000_000)} MB.
            </p>
          )}
          <div className="actions">
            {started && (
              <button className="secondary" disabled={busy} onClick={() => void finish()}>
                Finish practice
              </button>
            )}
          </div>
        </section>
      )}

      {finishing && <p role="status">Finishing…</p>}

      {phase.name === "opening" && (
        <p role="status">Waiting for the camera. Your browser may ask for permission.</p>
      )}

      {phase.name === "checking" && <p role="status">Checking the video…</p>}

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
                preview.current = element;
                if (element && element.srcObject !== stream) element.srcObject = stream;
              }}
            />
            {coaching && (
              <LiveCoach
                preview={preview}
                recording={phase.name === "recording"}
                goal={goal.trim() || null}
                speak={speaking}
                onSettled={onCoachSettled}
              />
            )}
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
          {isPlie ? <PoseReview
            key={phase.url}
            url={phase.url}
            maxSeconds={limits?.max_seconds ?? MAX_RECORDING_S}
            goal={goal.trim() || null}
            previous={previousTo(phase.attemptId)}
            onMeasured={({ problem: none, legs, repetitions }) => {
              if (none) return;
              const found = { attemptId: phase.attemptId, legs, plies: repetitions };
              setMeasured((all) => [...all, found]);
            }}
            after={(analysis) => {
              const saved = () => {
                if (!keepResults) return <p className="detail">Your measurements are not saved.</p>;
                if (!toResult(analysis)) return <p className="detail">There was nothing to save.</p>;
                // The server accepts results only for an attempt it knows has ended.
                if (phase.save !== "saved") return null;
                return (
                  <SaveResults
                    api={api}
                    attemptId={phase.attemptId}
                    analysis={analysis}
                    onBusy={setSavingResults}
                  />
                );
              };
              return (
                <>
                  {explain(plieReps(analysis))}
                  {saved()}
                </>
              );
            }}
          /> : (
            <VideoReview<Rep[]>
              key={phase.url}
              url={phase.url}
              maxSeconds={limits?.max_seconds ?? MAX_RECORDING_S}
              action={`Find my ${WORDS[movement].many}`}
              explanation={`This finds your body positions and measures your ${WORDS[movement].many}, on your device. The video is not sent anywhere for it. The first time loads about 20 MB.`}
              failure={`Your ${WORDS[movement].many} could not be measured.`}
              analyse={(poses) => findMovements(poses, [movement])}
            >
              {({ analysis, poses, seek }) =>
                bothLegs(poses) < SETTINGS.minCoverage ? (
                  <p>Both legs were not visible for enough of the video, so nothing was measured.</p>
                ) : (
                  <>
                    <MovementResults movement={movement} reps={analysis} onSeek={seek} />
                    {analysis.length === 0 && <p>{WORDS[movement].filming}</p>}
                    {explain(analysis)}
                    <MovementNotes />
                    <p className="detail">Your measurements are not saved.</p>
                  </>
                )
              }
            </VideoReview>
          )}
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
