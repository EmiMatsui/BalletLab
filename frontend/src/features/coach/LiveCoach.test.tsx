import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import fixtures from "../../../../shared/test_fixtures/plie.json";
import { type Landmark, openLivePoses, PoseError } from "../motion/poses";
import { LiveCoach } from "./LiveCoach";
import { say } from "./speech";

vi.mock("../motion/poses", async (original) => ({
  ...(await original<typeof import("../motion/poses")>()),
  openLivePoses: vi.fn(),
}));
vi.mock("./speech", () => ({ say: vi.fn(), stopSpeaking: vi.fn() }));

const movement = fixtures.cases.find((c) => c.name === "two noisy pliés");
const frames = (movement?.frames ?? []) as unknown as [number, Record<string, [number, number, number]>][];
let next: (() => void) | null;
let clock: number;
const close = vi.fn();
const onSettled = vi.fn();
const video = {
  videoWidth: movement?.width,
  videoHeight: movement?.height,
  requestVideoFrameCallback: (callback: () => void) => ((next = callback), 1),
  cancelVideoFrameCallback: vi.fn(),
} as unknown as HTMLVideoElement;

beforeEach(() => {
  vi.clearAllMocks();
  next = null;
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  let shown = 0;
  vi.mocked(openLivePoses).mockResolvedValue({
    close,
    look: (ms) => {
      const landmarks: Landmark[] = [];
      for (const [id, [x, y, visibility]] of Object.entries(frames[shown]?.[1] ?? {})) {
        landmarks[Number(id)] = { x, y, visibility };
      }
      shown++;
      return { timestampMs: ms, landmarks };
    },
  });
});
const preview = { current: video }; // the same object, as the page keeps it
const coach = (recording: boolean, speak = true) => (
  <LiveCoach preview={preview} recording={recording} goal={null} speak={speak} onSettled={onSettled} />
);

test("counts pliés from the live picture and says the number once", async () => {
  render(coach(true));
  await act(async () => undefined);
  const start = clock;
  act(() => {
    for (const [ms] of frames.slice(1)) {
      clock = start + ms;
      next?.();
    }
  });
  expect(screen.getByLabelText("2 pliés so far")).toBeVisible();
  expect(vi.mocked(say).mock.calls).toEqual([["1"], ["2"]]);
});

test("nothing is counted or said before recording, and leaving closes the model", async () => {
  const page = render(coach(false));
  await act(async () => undefined);
  act(() => {
    for (let i = 0; i < 80; i++) {
      clock += 67;
      next?.();
    }
  });
  expect(screen.queryByLabelText(/so far/)).not.toBeInTheDocument();
  expect(say).not.toHaveBeenCalled();
  page.unmount();
  expect(close).toHaveBeenCalledTimes(1);
});

test("a model that opens after leaving is closed again", async () => {
  const page = render(coach(false));
  page.unmount();
  await act(async () => undefined);
  expect(close).toHaveBeenCalledTimes(1);
});

test("a device that cannot do it is told, and practice goes on", async () => {
  vi.mocked(openLivePoses).mockRejectedValue(new PoseError("This needs WebGL."));
  render(coach(true));
  expect(await screen.findByText("No live coaching. This needs WebGL.")).toBeVisible();
  expect(onSettled).toHaveBeenLastCalledWith(true); // recording must not wait for it
});

/** Shows the whole movement, each frame this many times slower than it was filmed. */
const play = (slowness = 1) =>
  act(() => {
    const start = clock;
    for (const [ms] of frames.slice(1)) {
      clock = start + ms * slowness;
      next?.();
    }
  });

test("it reports when it is ready and when it closes", async () => {
  const page = render(coach(false));
  expect(onSettled).not.toHaveBeenCalled();
  await act(async () => undefined);
  expect(onSettled.mock.calls).toEqual([[true]]);
  page.unmount();
  expect(onSettled).toHaveBeenLastCalledWith(false);
});

test("a device that is too slow says so instead of showing zero without a reason", async () => {
  render(coach(true));
  await act(async () => undefined);
  play(5); // about 330 ms between frames
  expect(screen.getByText(/too slow to count live. Your recording is not affected/)).toBeVisible();
});

test("a muted coach counts silently, and each recording starts from zero", async () => {
  const page = render(coach(true, false));
  await act(async () => undefined);
  play();
  expect(screen.getByLabelText("2 pliés so far")).toBeVisible();
  expect(say).not.toHaveBeenCalled();
  page.rerender(coach(false, false));
  clock += 100;
  act(() => next?.());
  page.rerender(coach(true, false));
  clock += 100;
  act(() => next?.());
  expect(screen.getByLabelText("0 pliés so far")).toBeVisible();
});

test("a model that breaks later stops the coach and nothing else", async () => {
  const look = vi.fn(() => {
    throw new Error("lost");
  });
  vi.mocked(openLivePoses).mockResolvedValue({ close, look });
  render(coach(true));
  expect(await screen.findByText(/stopped working. Your recording continues/)).toBeVisible();
  act(() => next?.());
  expect(look).toHaveBeenCalledTimes(1);
});
