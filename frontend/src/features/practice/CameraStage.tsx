import { useRef } from "react";
import { LiveCoach } from "../coach/LiveCoach";

/** Keeps a recording, which lives in memory, to a bounded size. */
export const MAX_RECORDING_S = 60;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export type CameraPhase =
  | { name: "ready" }
  | { name: "countdown"; left: number }
  | { name: "starting" }
  | { name: "recording"; seconds: number };

interface Props {
  phase: CameraPhase;
  stream: MediaStream | null;
  coaching: boolean;
  goal: string | null;
  speaking: boolean;
  onCoachSettled: (settled: boolean) => void;
}

/** The camera picture, with the live coach, the countdown and the recording time on it. */
export function CameraStage({ phase, stream, coaching, goal, speaking, onCoachSettled }: Props) {
  const preview = useRef<HTMLVideoElement>(null);
  return (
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
          goal={goal}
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
  );
}
