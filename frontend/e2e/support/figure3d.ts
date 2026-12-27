/**
 * Draws a made-up dancer in three dimensions, so that the camera can stand anywhere,
 * and returns where the joints really are. No real person's picture is used.
 * It runs inside the page, so it can use nothing from outside itself.
 */
export interface Pose3d {
  /** Knee bend of both legs, with the feet staying where they are. */
  plie?: number;
  /** Rise of the heels, in degrees between the foot and the floor. */
  rise?: number;
  /** The left leg: angle from vertical, and knee bend. */
  lift?: number;
  knee?: number;
  /** Where the lifted leg goes: 0 is to the front, 90 to the side, 180 to the back. */
  toward?: number;
}
export interface Scene {
  /** Degrees around the dancer: 0 is the front, 90 is the dancer's left side. */
  camera?: number;
  metres?: number;
  /** Degrees that each knee and foot points outwards. */
  turnout?: number;
  dim?: boolean;
  skirt?: boolean;
}
/** MediaPipe's numbers for hips, knees, ankles and toes, with places in pixels. */
export type Joints = Record<number, { x: number; y: number }>;

export function drawFigure3d(pen: CanvasRenderingContext2D, pose: Pose3d, scene: Scene = {}): Joints {
  type V = [number, number, number]; // metres: to the dancer's left, up, forward
  const { plie = 0, rise = 0, lift = 0, knee = 0, toward = 90 } = pose;
  const { camera = 0, metres = 3.5, dim = false, skirt = false, turnout: TURNOUT = 60 } = scene;
  const { width, height } = pen.canvas;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const THIGH = 0.41;
  const SHIN = 0.4;
  const FOOT = 0.17;
  /** A direction `angle` away from straight down, towards a side of the dancer. */
  const down = (angle: number, heading: number, side: number): V => [
    side * Math.sin(rad(angle)) * Math.sin(rad(heading)),
    -Math.cos(rad(angle)),
    Math.sin(rad(angle)) * Math.cos(rad(heading)),
  ];
  const heel = 0.08 + FOOT * Math.sin(rad(rise));
  const hipY = heel + THIGH * Math.cos(rad(plie / 2)) + SHIN * Math.cos(rad(plie / 2));

  const legs = [1, -1].map((side) => {
    const hip: V = [side * 0.09, hipY, 0];
    const works = side === 1 && (lift > 0 || knee > 0);
    const heading = works ? toward : TURNOUT;
    const bend = works ? knee : plie;
    const angle = works ? lift + knee / 2 : plie / 2;
    const kneeAt = add(hip, down(angle, heading, side), THIGH);
    const ankle = add(kneeAt, down(angle - bend, heading, side), SHIN);
    const toe = works
      ? add(ankle, down(angle - bend + 15, heading, side), FOOT)
      : add(ankle, [side * Math.sin(rad(TURNOUT)) * Math.cos(rad(rise)) * FOOT, 0.03 - heel, Math.cos(rad(TURNOUT)) * Math.cos(rad(rise)) * FOOT]);
    return { side, hip, knee: kneeAt, ankle, toe };
  });

  const c = Math.cos(rad(camera));
  const s = Math.sin(rad(camera));
  const focal = height * 1.55;
  const project = ([x, y, z]: V) => {
    const across = x * c - z * s;
    const depth = metres - (x * s + z * c);
    return { x: width / 2 + (focal * across) / depth, y: height * 0.52 - (focal * (y - 0.85)) / depth, depth };
  };

  // Everything is made of balls, drawn from the furthest to the nearest.
  const balls: { at: V; size: number; color: [number, number, number] }[] = [];
  const limb = (a: V, b: V, from: number, to: number, color: [number, number, number]) => {
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      balls.push({ at: add(a, add(b, a, -1), t), size: from + (to - from) * t, color });
    }
  };
  const TIGHTS: [number, number, number] = [231, 185, 181];
  const SKIN: [number, number, number] = [217, 164, 126];
  const DARK: [number, number, number] = [43, 47, 74];
  const HAIR: [number, number, number] = [58, 42, 32];
  for (const leg of legs) {
    limb(leg.hip, leg.knee, 0.08, 0.052, TIGHTS);
    limb(leg.knee, leg.ankle, 0.052, 0.034, TIGHTS);
    limb(leg.ankle, leg.toe, 0.036, 0.022, [201, 143, 138]);
    limb(leg.ankle, add(leg.ankle, [0, -0.04, -0.03]), 0.034, 0.03, [201, 143, 138]);
    const shoulder: V = [leg.side * 0.17, hipY + 0.5, 0];
    const elbow = add(shoulder, [leg.side * 0.16, -0.2, 0.06]);
    limb(shoulder, elbow, 0.045, 0.036, SKIN);
    limb(elbow, add(elbow, [-leg.side * 0.02, -0.2, 0.12]), 0.036, 0.026, SKIN);
    limb([leg.side * 0.07, hipY - 0.01, 0], [leg.side * 0.05, hipY + 0.25, 0], 0.095, 0.085, DARK);
    limb([leg.side * 0.05, hipY + 0.25, 0], [leg.side * 0.13, hipY + 0.49, 0], 0.09, 0.065, DARK);
  }
  limb([0, hipY + 0.5, 0], [0, hipY + 0.62, 0.01], 0.05, 0.045, SKIN);
  const head: V = [0, hipY + 0.73, 0.02];
  limb(add(head, [0, -0.04, 0.015]), add(head, [0, 0.02, 0.01]), 0.085, 0.09, SKIN);
  limb(add(head, [0, 0.03, -0.03]), add(head, [0, 0.05, -0.01]), 0.095, 0.098, HAIR);
  limb(add(head, [0, 0.13, -0.06]), add(head, [0, 0.14, -0.06]), 0.04, 0.04, HAIR);
  for (const side of [1, -1]) {
    limb(add(head, [side * 0.033, 0.005, 0.098]), add(head, [side * 0.033, 0.006, 0.098]), 0.011, 0.011, [30, 30, 30]);
    limb(add(head, [side * 0.09, -0.01, 0.0]), add(head, [side * 0.09, 0.01, 0.0]), 0.016, 0.016, SKIN);
  }
  limb(add(head, [0, -0.03, 0.105]), add(head, [0, -0.015, 0.1]), 0.012, 0.01, [190, 135, 100]);
  limb(add(head, [-0.02, -0.065, 0.088]), add(head, [0.02, -0.065, 0.088]), 0.009, 0.009, [180, 82, 79]);

  pen.fillStyle = "#cfd6dc";
  pen.fillRect(0, 0, width, height);
  const wall = project([0, 0, -1.2]).y;
  pen.fillStyle = "#8d7b68";
  pen.fillRect(0, wall, width, height - wall);
  const shaded = balls.map((ball) => ({ ...ball, ...project(ball.at) })).sort((a, b) => b.depth - a.depth);
  for (const { x, y, depth, size, color } of shaded) {
    const r = (focal * size) / depth;
    const light = pen.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
    light.addColorStop(0, `rgb(${color.map((v) => Math.min(255, v * 1.08)).join(",")})`);
    light.addColorStop(1, `rgb(${color.map((v) => v * 0.86).join(",")})`);
    pen.fillStyle = light;
    pen.beginPath();
    pen.arc(x, y, r, 0, 7);
    pen.fill();
  }
  if (skirt) {
    // To just above the knees, and wider when a leg opens.
    const top = legs.map((leg) => project(add(leg.hip, [leg.side * 0.05, 0.08, 0])));
    const hem = legs.map((leg) => project(add(add(leg.hip, add(leg.knee, leg.hip, -1), 0.8), [leg.side * 0.09, 0, 0])));
    pen.fillStyle = "#5b3b57";
    pen.beginPath();
    for (const p of [top[0], hem[0], hem[1], top[1]]) if (p) pen.lineTo(p.x, p.y);
    pen.fill();
  }
  if (dim) {
    pen.fillStyle = "rgb(12 12 16 / 68%)";
    pen.fillRect(0, 0, width, height);
  }

  const joints: Joints = {};
  legs.forEach((leg, i) => {
    joints[23 + i] = project(leg.hip);
    joints[25 + i] = project(leg.knee);
    joints[27 + i] = project(leg.ankle);
    joints[31 + i] = project(leg.toe);
  });
  return joints;
}
