import type { Phase } from "../motion/plie";

const LABELS: [Phase["state"], string][] = [
  ["ready", "Standing"],
  ["descending", "Going down"],
  ["bottom", "At the bottom"],
  ["ascending", "Coming up"],
  ["unknown", "Not recognized"],
];

/** The whole video from left to right. The table below it has the same information as text. */
export function Timeline({ phases, onSeek }: { phases: Phase[]; onSeek: (ms: number) => void }) {
  const start = phases[0]?.startMs ?? 0;
  const length = (phases.at(-1)?.endMs ?? 0) - start;
  if (!(length > 0)) return null;
  const used = new Set(phases.map((phase) => phase.state));
  return (
    <div className="timeline">
      {/* A shortcut for a mouse or finger. The keyboard has the Watch buttons and the video. */}
      <div
        className="phases"
        aria-hidden="true"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onSeek(start + ((event.clientX - box.left) / box.width) * length);
        }}
      >
        {phases.map((phase) => (
          <span
            key={phase.startMs}
            className={phase.state}
            style={{ width: `${((phase.endMs - phase.startMs) / length) * 100}%` }}
          />
        ))}
      </div>
      <ul className="key" aria-hidden="true">
        {LABELS.filter(([state]) => used.has(state)).map(([state, label]) => (
          <li key={state}>
            <span className={state} /> {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
