import type { Capabilities, ProfileUpdate } from "../../services/api";
import { ACCEPTED_TYPES } from "../../shared/videoFile";
import { WORDS } from "../coach/movementFeedback";
import { canSpeak } from "../coach/speech";
import { type Movement, MOVEMENTS } from "../motion/movements";

type Choices = Pick<ProfileUpdate, "keep_raw_video" | "keep_derived_data" | "spoken_cues">;

interface Props {
  movement: Movement;
  onMovement: (movement: Movement) => void;
  goal: string;
  onGoal: (goal: string) => void;
  /** Suggested goals. */
  goals: string[];
  /** Null until loaded. */
  limits: Capabilities["video"] | null;
  /** Practice has begun, so the movement and goal are fixed. */
  started: boolean;
  busy: boolean;
  coaching: boolean;
  onCoaching: (coaching: boolean) => void;
  choices: { [Key in keyof Choices]-?: boolean };
  /** Saves the choice on the server. */
  onChoice: (change: Choices) => void;
  onCamera: () => void;
  onFile: (file: File | undefined) => void;
  onFinish: () => void;
}

/** What to practise, what may be kept, and where the video comes from. */
export function PracticeSetup({
  movement, onMovement, goal, onGoal, goals, limits, started, busy, coaching, onCoaching,
  choices, onChoice, onCamera, onFile, onFinish,
}: Props) {
  const isPlie = movement === "plie";
  return (
    <section aria-label="Set up">
      <label>
        Which movement?
        <select
          value={movement}
          disabled={started}
          onChange={(event) => onMovement(event.target.value as Movement)}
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
        onChange={(event) => onGoal(event.target.value)}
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
            checked={choices.keep_raw_video}
            disabled={busy}
            onChange={(event) => onChoice({ keep_raw_video: event.target.checked })}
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
            checked={choices.keep_derived_data}
            disabled={busy}
            onChange={(event) => onChoice({ keep_derived_data: event.target.checked })}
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
            onChange={(event) => onCoaching(event.target.checked)}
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
            checked={choices.spoken_cues}
            disabled={busy}
            onChange={(event) => onChoice({ spoken_cues: event.target.checked })}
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
      <button disabled={busy} onClick={onCamera}>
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
          onChange={(event) => onFile(event.target.files?.[0])}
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
          <button className="secondary" disabled={busy} onClick={onFinish}>
            Finish practice
          </button>
        )}
      </div>
    </section>
  );
}
