import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { PlieAnalysis } from "../motion/plie";
import { PlieResults } from "./PlieResults";
import { PoseReview } from "./PoseReview";
import { coverage, findPoses, frameAt, framePicker, hasGraphicsChip, isClear, type Landmark, PoseError, type Poses } from "../motion/poses";

vi.mock("../motion/poses", async (original) => ({
  ...(await original<typeof import("../motion/poses")>()),
  findPoses: vi.fn(), // jsdom cannot read videos; the browser tests cover this
}));

const body = (changes: Partial<Landmark> = {}, ids: number[] = []) =>
  Array.from({ length: 33 }, (_, id) => ({
    x: 0.5,
    y: id / 40,
    visibility: 0.9,
    ...(ids.includes(id) ? changes : {}),
  }));
const poses = (...all: (Landmark[] | null)[]): Poses => ({
  width: 640,
  height: 480,
  frames: all.map((landmarks, i) => ({ timestampMs: (i * 1000) / 15, landmarks })),
});

beforeEach(() => {
  vi.mocked(findPoses).mockReset();
});

const open = () => render(<PoseReview url="blob:video" maxSeconds={60} />);
const find = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Find my pliés" }));
  await act(async () => undefined);
};

test("only points that are visible and inside the picture count", () => {
  expect(isClear({ x: 0, y: 1, visibility: 0.5 })).toBe(true);
  for (const bad of [
    undefined,
    { x: 0.5, y: 0.5, visibility: 0.49 },
    { x: 1.01, y: 0.5, visibility: 1 },
    { x: 0.5, y: -0.01, visibility: 1 },
    { x: NaN, y: 0.5, visibility: 1 },
  ]) {
    expect(isClear(bad)).toBe(false);
  }
});

test("coverage separates a missing person from hidden legs", () => {
  const hiddenKnee = body({ visibility: 0.1 }, [25]);
  expect(coverage(poses(body(), body(), hiddenKnee, null))).toEqual({ body: 0.75, legs: 0.5 });
  expect(coverage(poses())).toEqual({ body: 0, legs: 0 });
});

test("the positions follow the time of the video", () => {
  const found = poses(body(), null, body());
  expect(frameAt(found, 0)).toBe(found.frames[0]);
  expect(frameAt(found, 0.07)).toBe(found.frames[1]);
  expect(frameAt(found, 0.2)).toBe(found.frames[2]);
  expect(frameAt(found, 9)).toBeUndefined(); // too far from anything that was checked
  expect(frameAt(poses(), 0)).toBeUndefined();
});

test("an imitated graphics chip is not used", () => {
  const chip = (name: string | null) => {
    const gl = { RENDERER: 1, getParameter: () => name, getExtension: () => null };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(name ? (gl as never) : null);
    return hasGraphicsChip();
  };
  expect(chip("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)")).toBe(false);
  expect(chip("llvmpipe (LLVM 17.0.6, 256 bits)")).toBe(false);
  expect(chip("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)")).toBe(false);
  expect(chip(null)).toBe(false);
  expect(chip("ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)")).toBe(true);
  expect(chip("Mali-G78")).toBe(true);
  vi.restoreAllMocks();
});

test("missed frames are fetched once, and a gap in the video itself is accepted", () => {
  const pick = framePicker();
  expect([30, 66, 100, 132].map(pick)).toEqual(["skip", "check", "skip", "check"]);
  expect(pick(700)).toEqual({ backTo: 132 });
  // Going back shows the last frame again, and this time the missing ones.
  expect([132, 330, 580].map(pick)).toEqual(["skip", "check", "check"]);
  expect(pick(1200)).toEqual({ backTo: 580 });
  expect([580, 1200, 1300].map(pick)).toEqual(["skip", "check", "check"]); // really missing
});

test("nothing is analysed until asked, and then the result is drawn", async () => {
  vi.mocked(findPoses).mockResolvedValue(poses(body({ visibility: 0.1 }, [25]), body()));
  const { container } = open();
  expect(findPoses).not.toHaveBeenCalled();
  await find();
  expect(screen.getByRole("status")).toHaveTextContent("found in 100% of the video");
  expect(screen.getByRole("status")).toHaveTextContent("legs were clear in 50%");
  expect(screen.getByRole("status")).toHaveTextContent("head to feet");
  expect(container.querySelector('[data-joint="26"]')).toBeInTheDocument();
  expect(container.querySelector('[data-joint="25"]')).not.toBeInTheDocument(); // hidden
  expect(screen.getByRole("heading", { name: "Pliés were not measured" })).toBeVisible();
});

test("an empty video draws nothing and says so", async () => {
  vi.mocked(findPoses).mockResolvedValue(poses(null, null));
  const { container } = open();
  await find();
  expect(screen.getByRole("status")).toHaveTextContent("Nobody was found");
  expect(screen.queryByRole("heading", { name: /plié/i })).not.toBeInTheDocument();
  expect(container.querySelector("svg")).not.toBeInTheDocument();
});

test("a problem is explained and can be tried again", async () => {
  vi.mocked(findPoses).mockRejectedValueOnce(new PoseError("Check your connection."));
  vi.mocked(findPoses).mockResolvedValue(poses(body()));
  open();
  await find();
  expect(screen.getByRole("alert")).toHaveTextContent("Check your connection.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("status")).toHaveTextContent("found in 100%");
});

test("cancelling and leaving both stop the work", async () => {
  vi.mocked(findPoses).mockReturnValue(new Promise(() => undefined));
  const page = open();
  await find();
  expect(screen.getByRole("progressbar")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await find();
  page.unmount();
  const signals = vi.mocked(findPoses).mock.calls.map((call) => call[2].aborted);
  expect(signals).toEqual([true, true]);
});

const measured: PlieAnalysis = {
  problem: null,
  legs: "both",
  standingBendDeg: 5,
  phases: [],
  repetitions: [
    { startMs: 1000, bottomStartMs: 1840, bottomEndMs: 2000, endMs: 3100, maxBendDeg: 58.2, confidence: 0.9 },
  ],
};
const show = (changes: Partial<PlieAnalysis>) =>
  render(<PlieResults analysis={{ ...measured, ...changes }} goal={null} onSeek={vi.fn()} />);

test("each plié is shown with rounded measurements", () => {
  show({ legs: "left" });
  expect(screen.getByRole("heading")).toHaveTextContent("1 plié found");
  const cells = screen.getAllByRole("cell").map((cell) => cell.textContent);
  expect(cells).toEqual(["60°", "0.8 s", "0.2 s", "1.1 s"]);
  expect(screen.getByText(/Only your left leg/)).toBeVisible();
});

test("finding no pliés is different from being unable to measure", () => {
  const page = show({ repetitions: [] });
  expect(screen.getByRole("heading")).toHaveTextContent("No pliés found");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  page.unmount();
  show({ problem: "no_standing_position", repetitions: [] });
  expect(screen.getByRole("heading")).toHaveTextContent("Pliés were not measured");
  expect(screen.getByText(/No standing position/)).toBeVisible();
});

test("a part that could not be recognized is mentioned if it could hide a plié", () => {
  const unknown = (endMs: number) => ({
    phases: [{ state: "unknown" as const, startMs: 1000, endMs }],
  });
  const page = show(unknown(2700));
  expect(screen.getByText(/1.7 s of the video could not be recognized/)).toBeVisible();
  page.unmount();
  show(unknown(1400));
  expect(screen.queryByText(/could not be recognized/)).not.toBeInTheDocument();
});
