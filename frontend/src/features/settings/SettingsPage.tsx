import { type FormEvent, useCallback, useState } from "react";
import {
  getCapabilities,
  isSignInProblem,
  type Profile,
  type ProfileUpdate,
  type UserApi,
} from "../../services/api";
import { ConfirmDelete } from "../../shared/ConfirmDelete";
import { LoadStatus } from "../../shared/LoadStatus";
import { describe, useLoad } from "../../shared/useLoad";

const MAX_GOALS = 10;
const LEVELS: { value: NonNullable<Profile["experience_level"]>; label: string }[] = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

interface Props {
  api: UserApi;
  onSignedOut: (reason: string) => void;
}

export function SettingsPage({ api, onSignedOut }: Props) {
  const load = useCallback(async () => {
    const [profile, capabilities] = await Promise.all([api.getProfile(), getCapabilities()]);
    return { profile, canKeep: capabilities.video.storage };
  }, [api]);
  const { state, retry } = useLoad(load, onSignedOut);
  const [erased, setErased] = useState(false);

  return (
    <main>
      <h1>Settings</h1>
      <LoadStatus state={state} retry={retry} />
      {state.phase === "ready" && (
        <>
          <SettingsForm api={api} onSignedOut={onSignedOut} {...state.data} />
          <section aria-labelledby="erase">
            <h2 id="erase">Start over</h2>
            <p>
              The advice under Progress is worked out from your saved measurements. Deleting them
              resets it.
            </p>
            <ConfirmDelete
              label="Delete all my measurements"
              warning="Every saved measurement will be deleted. Your sessions and kept videos stay."
              onConfirm={async () => {
                await api.deleteAllAnalyses();
                setErased(true);
              }}
            />
            <p role="status">{erased && "Your measurements were deleted."}</p>
          </section>
          <section aria-labelledby="account">
            <h2 id="account">Delete your account</h2>
            <p>This also signs you out everywhere. You can start again with an empty account.</p>
            <ConfirmDelete
              label="Delete my account"
              warning="Your settings, goals, sessions, measurements and kept videos will all be deleted."
              onConfirm={async () => {
                try {
                  await api.deleteAccount();
                } catch (error) {
                  if (!isSignInProblem(error)) throw error;
                  onSignedOut(error.message);
                  return;
                }
                onSignedOut("Your account was deleted.");
              }}
            />
          </section>
        </>
      )}
    </main>
  );
}

function SettingsForm({
  api,
  onSignedOut,
  profile,
  canKeep,
}: Props & { profile: Profile; canKeep: boolean }) {
  const [level, setLevel] = useState(profile.experience_level);
  const [goals, setGoals] = useState(profile.goals);
  const [newGoal, setNewGoal] = useState("");
  const [keep, setKeep] = useState(profile.keep_raw_video);
  const [keepResults, setKeepResults] = useState(profile.keep_derived_data);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [problem, setProblem] = useState("");

  const changed = () => {
    setStatus("idle");
  };

  const withNewGoal = () => {
    const goal = newGoal.trim();
    return goal && !goals.includes(goal) && goals.length < MAX_GOALS ? [...goals, goal] : goals;
  };

  const addGoal = () => {
    setGoals(withNewGoal());
    setNewGoal("");
    changed();
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    // A goal typed but not added yet is clearly meant to be saved too.
    const update: ProfileUpdate = { experience_level: level, goals: withNewGoal(), keep_derived_data: keepResults };
    if (canKeep) update.keep_raw_video = keep;
    setStatus("saving");
    setProblem("");
    try {
      const saved = await api.updateProfile(update);
      setGoals(saved.goals);
      setNewGoal("");
      setStatus("saved");
    } catch (error) {
      if (isSignInProblem(error)) {
        onSignedOut(error.message);
        return;
      }
      setProblem(describe(error));
      setStatus("idle");
    }
  };

  return (
    <form onSubmit={(event) => void save(event)}>
      <section>
        <label htmlFor="level">Experience</label>
        <select
          id="level"
          value={level ?? ""}
          onChange={(event) => {
            setLevel(LEVELS.find((l) => l.value === event.target.value)?.value ?? null);
            changed();
          }}
        >
          <option value="">Prefer not to say</option>
          {LEVELS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </section>

      <section aria-labelledby="goals-title">
        <h2 id="goals-title">Goals</h2>
        <p>They are suggested when you start a practice.</p>
        {goals.length > 0 && (
          <ul className="techniques" aria-label="Your goals">
            {goals.map((goal) => (
              <li key={goal}>
                <span>{goal}</span>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Remove goal: ${goal}`}
                  onClick={() => {
                    setGoals(goals.filter((g) => g !== goal));
                    changed();
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {goals.length < MAX_GOALS ? (
          <>
            <label htmlFor="new-goal">New goal</label>
            <input
              id="new-goal"
              maxLength={200}
              value={newGoal}
              onChange={(event) => {
                setNewGoal(event.target.value);
                changed();
              }}
              onKeyDown={(event) => {
                // Enter adds the goal. While typing Japanese, Enter only confirms the text.
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                addGoal();
              }}
            />
            <button type="button" className="secondary" disabled={!newGoal.trim()} onClick={addGoal}>
              Add goal
            </button>
          </>
        ) : (
          <p className="detail">You have {MAX_GOALS} goals, which is the most you can keep.</p>
        )}
      </section>

      <section aria-labelledby="privacy">
        <h2 id="privacy">Privacy</h2>
        {canKeep ? (
          <label className="choice">
            <input
              type="checkbox"
              checked={keep}
              onChange={(event) => {
                setKeep(event.target.checked);
                changed();
              }}
            />
            <span>
              Keep my videos on the server
              <span className="detail">
                {" "}
                Off means no video is sent. Turning it off does not delete videos you already kept.
                You can delete those under Past sessions.
              </span>
            </span>
          </label>
        ) : (
          <p>This server does not keep videos.</p>
        )}
        <label className="choice">
          <input
            type="checkbox"
            checked={keepResults}
            onChange={(event) => {
              setKeepResults(event.target.checked);
              changed();
            }}
          />
          <span>
            Save my plié measurements
            <span className="detail">
              {" "}
              Saves the number of pliés, how far your knees bent, the times, and which legs were
              measured. Your body positions are never sent. Turning it off does not delete
              measurements you already saved. You can delete those under Past sessions.
            </span>
          </span>
        </label>
      </section>

      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
      <button disabled={status === "saving"}>{status === "saving" ? "Saving…" : "Save settings"}</button>
      <p role="status">{status === "saved" && "Settings saved."}</p>
    </form>
  );
}
