import type { UserApi } from "../../services/api";
import { Explain } from "../coach/Explain";
import type { Plie } from "../coach/feedback";
import { noteMovement, WORDS } from "../coach/movementFeedback";
import { bothLegs } from "../motion/legs";
import { findMovements, type Movement, plieReps, type Rep } from "../motion/movements";
import { type Legs, SETTINGS } from "../motion/plie";
import { MovementNotes, MovementResults } from "../results/MovementResults";
import { PoseReview } from "../results/PoseReview";
import { toResult } from "../results/saved";
import { VideoReview } from "../results/VideoReview";
import { SaveResults } from "./SaveResults";

interface Props {
  api: UserApi;
  movement: Movement;
  url: string;
  maxSeconds: number;
  goal: string | null;
  attemptId: string;
  /** The server accepts results only for an attempt it knows has ended. */
  attemptSaved: boolean;
  /** Pliés of an earlier attempt to compare with. */
  previous: Plie[] | undefined;
  keepResults: boolean;
  canExplain: boolean;
  onMeasured: (legs: Legs | null, plies: Plie[]) => void;
  onSaving: (saving: boolean) => void;
  onSignedOut: (reason: string) => void;
}

/** The video of one attempt, with what can be measured in it when the dancer asks. */
export function Measurements({
  api, movement, url, maxSeconds, goal, attemptId, attemptSaved, previous, keepResults,
  canExplain, onMeasured, onSaving, onSignedOut,
}: Props) {
  const explain = (reps: Rep[]) =>
    canExplain && (
      <Explain
        api={api}
        notes={noteMovement(reps).map((note) => ({ ...note, movement }))}
        onSignedOut={onSignedOut}
      />
    );

  if (movement === "plie") {
    return (
      <PoseReview
        url={url}
        maxSeconds={maxSeconds}
        goal={goal}
        previous={previous}
        onMeasured={({ problem: none, legs, repetitions }) => {
          if (!none) onMeasured(legs, repetitions);
        }}
        after={(analysis) => {
          const saved = () => {
            if (!keepResults) return <p className="detail">Your measurements are not saved.</p>;
            if (!toResult(analysis)) return <p className="detail">There was nothing to save.</p>;
            // The server accepts results only for an attempt it knows has ended.
            if (!attemptSaved) return null;
            return (
              <SaveResults
                api={api}
                attemptId={attemptId}
                analysis={analysis}
                onBusy={onSaving}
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
      />
    );
  }
  return (
    <VideoReview<Rep[]>
      url={url}
      maxSeconds={maxSeconds}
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
  );
}
