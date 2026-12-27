import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import fixtures from "../../../../shared/test_fixtures/plie.json";
import { findPoses, type Landmark, type Poses } from "../motion/poses";
import { openVideoFile, VideoFileError } from "../../shared/videoFile";
import { ComparePage } from "./ComparePage";

vi.mock("../motion/poses", async (original) => ({
  ...(await original<typeof import("../motion/poses")>()),
  findPoses: vi.fn(),
}));
vi.mock("../../shared/videoFile", async (original) => ({
  ...(await original<typeof import("../../shared/videoFile")>()),
  openVideoFile: vi.fn(),
}));

function movement(name: string): Poses {
  const found = fixtures.cases.find((c) => c.name === name);
  if (!found) throw new Error(name);
  const frames = found.frames as unknown as [number, Record<string, [number, number, number]>][];
  return {
    width: found.width,
    height: found.height,
    frames: frames.map(([timestampMs, marks]) => {
      const landmarks: Landmark[] = [];
      for (const [id, [x, y, visibility]] of Object.entries(marks)) {
        landmarks[Number(id)] = { x, y, visibility };
      }
      return { timestampMs, landmarks };
    }),
  };
}

const revokeObjectURL = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ video: { max_seconds: 60, max_bytes: 1e6 } }))),
  );
  URL.revokeObjectURL = revokeObjectURL;
  let n = 0;
  vi.mocked(openVideoFile).mockReset().mockImplementation(() => Promise.resolve(`blob:${++n}`));
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});

const choose = async (label: string) => {
  const input = await screen.findByLabelText(label);
  await vi.waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { files: [new File(["x"], "a.mp4", { type: "video/mp4" })] } });
};
const compare = async () => {
  await choose("Choose: your video");
  await choose("Choose: reference video");
  const button = screen.getByRole("button", { name: "Compare" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

test("shows both pliés, and moving the slider moves both videos", async () => {
  vi.mocked(findPoses)
    .mockResolvedValueOnce(movement("two noisy pliés"))
    .mockResolvedValueOnce(movement("deep, held and filmed upright"));
  const page = render(<ComparePage />);
  await compare();
  expect(await screen.findByRole("heading", { name: "Side by side" })).toBeVisible();
  expect(screen.getAllByRole("cell").slice(0, 2).map((c) => c.textContent)).toEqual(["60°", "95°"]);
  const slider = screen.getByLabelText("Move through the plié");
  fireEvent.change(slider, { target: { value: slider.getAttribute("max") } });
  const yours = screen.getByLabelText<HTMLVideoElement>("Your video");
  const reference = screen.getByLabelText<HTMLVideoElement>("Reference video");
  expect(yours.currentTime).toBeGreaterThan(2);
  expect(reference.currentTime).toBeGreaterThan(yours.currentTime);
  page.unmount();
  expect(revokeObjectURL.mock.calls.flat().sort()).toEqual(["blob:1", "blob:2"]);
});

test("choosing another plié moves both videos to it", async () => {
  const two = movement("two noisy pliés");
  vi.mocked(findPoses).mockResolvedValueOnce(two).mockResolvedValueOnce(two);
  render(<ComparePage />);
  await compare();
  await screen.findByRole("heading", { name: "Side by side" });
  const slider = screen.getByLabelText("Move through the plié");
  fireEvent.change(slider, { target: { value: "30" } });
  const yours = screen.getByLabelText<HTMLVideoElement>("Your video");
  const reference = screen.getByLabelText<HTMLVideoElement>("Reference video");
  const before = [yours.currentTime, reference.currentTime];
  const [mine] = screen.getAllByRole("combobox");
  fireEvent.change(mine as HTMLElement, { target: { value: "1" } });
  expect(slider).toHaveValue("0");
  expect(yours.currentTime).toBeGreaterThan(before[0] ?? NaN); // the second plié is later
  expect(reference.currentTime).toBeLessThan(before[1] ?? NaN); // back to its start
});

test("comparing waits until a replaced video has been checked", async () => {
  render(<ComparePage />);
  await choose("Choose: your video");
  await choose("Choose: reference video");
  const button = screen.getByRole("button", { name: "Compare" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  let finish: (url: string) => void = () => undefined;
  vi.mocked(openVideoFile).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await choose("Change: your video");
  expect(button).toBeDisabled();
  finish("blob:new");
  await vi.waitFor(() => expect(button).toBeEnabled());
});

test("nothing is invented when one video has no plié", async () => {
  vi.mocked(findPoses)
    .mockResolvedValueOnce(movement("two noisy pliés"))
    .mockResolvedValueOnce(movement("sitting"));
  render(<ComparePage />);
  await compare();
  expect(await screen.findByText(/No plié was found in: reference video/)).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

test("an unusable file is explained", async () => {
  vi.mocked(openVideoFile).mockRejectedValue(new VideoFileError("Choose an MP4."));
  render(<ComparePage />);
  await choose("Choose: your video");
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose an MP4.");
  expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
});
