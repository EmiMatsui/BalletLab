import { useState } from "react";

const [W, H] = [340, 150];
const [LEFT, RIGHT, TOP, BOTTOM] = [44, 12, 12, 24];

interface Props {
  title: string;
  note: string;
  /** Oldest first. */
  points: { label: string; value: number }[];
  format: (value: number) => string;
  /** The vertical axis ends at a multiple of this, so small changes do not look large. */
  atLeast: number;
}

/** One line. The numbers are also in the table below the charts. */
export function TrendChart({ title, note, points, format, atLeast }: Props) {
  const [near, setNear] = useState<number | null>(null);
  const top = Math.max(1, Math.ceil(Math.max(...points.map((p) => p.value)) / atLeast)) * atLeast;
  const x = (i: number) => LEFT + ((W - LEFT - RIGHT) * i) / Math.max(1, points.length - 1);
  const y = (value: number) => H - BOTTOM - ((H - TOP - BOTTOM) * value) / top;
  const shown = points[near ?? points.length - 1];
  return (
    <figure className="trend">
      <figcaption>
        <strong>{title}</strong>
        <span className="detail">{note}</span>
        {shown && (
          <span>
            {format(shown.value)} <span className="detail">{shown.label}</span>
          </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${title}, from ${format(points[0]?.value ?? 0)} to ${format(points.at(-1)?.value ?? 0)} over ${points.length} attempts`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = ((event.clientX - box.left) / box.width) * W;
          const step = (W - LEFT - RIGHT) / Math.max(1, points.length - 1);
          setNear(Math.min(points.length - 1, Math.max(0, Math.round((at - LEFT) / step))));
        }}
        onPointerLeave={() => setNear(null)}
      >
        {[0, top / 2, top].map((value) => (
          <g key={value}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(value)} y2={y(value)} />
            <text x={LEFT - 6} y={y(value) + 4} textAnchor="end">
              {format(value)}
            </text>
          </g>
        ))}
        <text x={LEFT} y={H - 6}>Oldest</text>
        <text x={W - RIGHT} y={H - 6} textAnchor="end">Newest</text>
        <polyline className="line" points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
        {points.map((p, i) => (
          <circle key={i} className="dot" cx={x(i)} cy={y(p.value)} r={i === near ? 6 : 4} />
        ))}
      </svg>
    </figure>
  );
}
