import { isClear, type Landmark } from "../motion/poses";

const BONES = [
  [11, 12], [11, 23], [12, 24], [23, 24], // body
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], // legs
] as const;
const JOINTS = [...new Set(BONES.flat())];

interface Props {
  width: number;
  height: number;
  landmarks: Landmark[];
  mirrored?: boolean;
}

export function Skeleton({ width, height, landmarks, mirrored = false }: Props) {
  const point = (id: number) => {
    const mark = landmarks[id];
    return isClear(mark) ? { x: mark.x * width, y: mark.y * height } : null;
  };
  const unit = Math.max(width, height) / 300;
  // An SVG fits its box the same way as the video, so the two stay aligned.
  return (
    <svg className={mirrored ? "skeleton mirrored" : "skeleton"} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {["#000", "#ffd84d"].map((color, i) =>
        BONES.map(([from, to]) => {
          const [a, b] = [point(from), point(to)];
          return (
            a && b && (
              <line
                key={`${color}-${from}-${to}`}
                x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke={color}
                strokeWidth={unit * (i ? 1.2 : 2.4)}
              />
            )
          );
        }),
      )}
      {JOINTS.map((id) => {
        const p = point(id);
        return (
          p && (
            <circle key={id} data-joint={id} cx={p.x} cy={p.y} r={unit * 1.8} fill="#ffd84d" stroke="#000" />
          )
        );
      })}
    </svg>
  );
}
