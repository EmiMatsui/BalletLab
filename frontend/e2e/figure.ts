/**
 * Draws a made-up person from the front, with turned-out legs and both knees
 * bent by the given number of degrees. No real person's picture is used.
 * `other` lifts or bends only the leg on the right of the picture, or lifts the heels.
 * It runs inside the page, so it can use nothing from outside itself.
 */
export interface Other {
  /** Degrees between the lifted leg and straight down. */
  lift?: number;
  /** Knee bend of the lifted leg. */
  knee?: number;
  /** How far the heels are lifted, as a share of the lower leg. */
  rise?: number;
}
export function drawFigure(
  pen: CanvasRenderingContext2D,
  bend: number,
  { lift = 0, knee: own = bend, rise = 0 }: Other = {},
) {
  const { width, height } = pen.canvas;
  const unit = height / 10;
  const middle = width / 2;
  const floor = height * 0.93;
  const bone = unit * 1.85;
  const half = (bend * Math.PI) / 360;
  const heel = floor - unit * 0.25 - rise * bone;
  const hips = heel - 2 * bone * Math.cos(half);
  const shoulders = hips - unit * 2.35;
  const face = shoulders - unit * 0.95;

  const limb = (points: [number, number][], from: number, to: number, color: string) => {
    pen.fillStyle = color;
    for (let i = 0; i < (points.length - 1) * 24; i++) {
      const part = Math.floor(i / 24);
      const a = points[part] as [number, number];
      const b = points[part + 1] as [number, number];
      const t = (i % 24) / 24;
      const size = from + ((to - from) * i) / ((points.length - 1) * 24);
      pen.beginPath();
      pen.arc(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, size / 2, 0, 7);
      pen.fill();
    }
  };
  const oval = (x: number, y: number, w: number, h: number, color: string) => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.ellipse(x, y, w, h, 0, 0, 7);
    pen.fill();
  };

  pen.fillStyle = "#cfd6dc";
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = "#8d7b68";
  pen.fillRect(0, height * 0.9, width, height * 0.1);
  for (const side of [-1, 1]) {
    const x = middle + side * unit * 0.42;
    const turn = side === 1 ? (lift * Math.PI) / 180 : 0;
    const part = side === 1 ? (own * Math.PI) / 360 : half;
    const step = (from: [number, number], angle: number, length: number): [number, number] => [
      from[0] + side * length * Math.sin(angle),
      from[1] + length * Math.cos(angle),
    ];
    const knee = step([x, hips], turn + part, bone);
    const ankle = step(knee, turn - part, bone);
    const lifted = side === 1 && (lift > 0 || own !== bend);
    const toe: [number, number] = lifted
      ? step(ankle, turn - part + 0.25, unit * 0.55)
      : [x + side * unit * (0.55 - rise * 0.6), floor - unit * 0.05];
    limb([[x, hips], knee, ankle], unit * 0.72, unit * 0.34, "#e7b9b5");
    limb([ankle, toe], unit * 0.3, unit * 0.2, "#c98f8a");
  }
  pen.fillStyle = "#2b2f4a";
  pen.beginPath();
  pen.moveTo(middle - unit * 0.85, shoulders);
  pen.lineTo(middle + unit * 0.85, shoulders);
  pen.quadraticCurveTo(middle + unit * 0.5, hips - unit * 1.1, middle + unit * 0.75, hips + unit * 0.1);
  pen.quadraticCurveTo(middle, hips + unit * 0.7, middle - unit * 0.75, hips + unit * 0.1);
  pen.quadraticCurveTo(middle - unit * 0.5, hips - unit * 1.1, middle - unit * 0.85, shoulders);
  pen.fill();
  for (const side of [-1, 1]) {
    const at = (x: number, y: number): [number, number] => [middle + side * unit * x, shoulders + unit * y];
    limb([at(0.85, 0.15), at(1.5, 1.2), at(1.35, 2.3)], unit * 0.4, unit * 0.24, "#d9a47e");
  }
  limb([[middle, shoulders], [middle, shoulders - unit * 0.5]], unit * 0.45, unit * 0.4, "#d9a47e");
  oval(middle, face - unit * 0.1, unit * 0.45, unit * 0.55, "#3a2a20");
  oval(middle, face - unit * 0.68, unit * 0.2, unit * 0.2, "#3a2a20");
  oval(middle, face + unit * 0.03, unit * 0.37, unit * 0.48, "#d9a47e");
  for (const side of [-1, 1]) {
    const x = middle + side * unit * 0.15;
    oval(x, face - unit * 0.02, unit * 0.075, unit * 0.04, "#fff");
    oval(x, face - unit * 0.02, unit * 0.035, unit * 0.035, "#222");
    pen.fillRect(x - unit * 0.08, face - unit * 0.12, unit * 0.16, unit * 0.025);
  }
  oval(middle, face + unit * 0.13, unit * 0.04, unit * 0.04, "#a9714f");
  oval(middle, face + unit * 0.27, unit * 0.1, unit * 0.035, "#b4524f");
}
