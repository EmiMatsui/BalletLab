import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { UserApi } from "../../services/api";
import { findPoses, type Poses } from "../motion/poses";
import { film, lift, plie, releve, repeat } from "../motion/testBody";
import { openVideoFile, VideoFileError } from "../../shared/videoFile";
import { ReviewPage } from "./ReviewPage";

vi.mock("../../shared/videoFile", async (original) => ({
  ...(await original<typeof import("../../shared/videoFile")>()),
  openVideoFile: vi.fn(),
}));
vi.mock("../motion/poses", async (original) => ({
  ...(await original<typeof import("../motion/poses")>()),
  findPoses: vi.fn(),
}));

const revoke = vi.fn();
let explanations = false;
beforeEach(() => {
  explanations = false;
  revoke.mockReset();
  URL.revokeObjectURL = revoke;
  let n = 0;
  vi.mocked(openVideoFile).mockReset().mockImplementation(() => Promise.resolve(`blob:${++n}`));
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(Response.json({ video: { max_seconds: 60, max_bytes: 1e6 }, coach: { explanations } })),
    ),
  );
});

const open = async () => {
  const page = render(<ReviewPage api={{} as UserApi} onSignedOut={vi.fn()} />);
  await act(async () => undefined);
  return page;
};
const choose = async (label: string) => {
  const files = [new File(["x"], "a.mp4", { type: "video/mp4" })];
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
  await act(async () => undefined);
};
const review = async (poses: Poses) => {
  vi.mocked(findPoses).mockResolvedValue(poses);
  const page = await open();
  await choose("Choose a video");
  fireEvent.click(screen.getByRole("button", { name: "Review this video" }));
  await act(async () => undefined);
  return page;
};
const parts = () =>
  within(screen.getByRole("list", { name: "Parts of the video" }))
    .getAllByRole("heading")
    .map((h) => h.textContent);
const three = <T,>(value: T) => [value, value, value];

test("shows the parts, gives feedback on each movement, and leaves the unknown one unnamed", async () => {
  await review(
    film([
      ...repeat([plie(80), plie(40), plie(80)]),
      ...repeat(three(lift(60, 80))),
      ...repeat([lift(38), lift(20), lift(38)]),
    ]),
  );
  expect(parts()).toEqual(["Part 1: 3 pliés", "Part 2: not recognized", "Part 3: 3 tendus"]);
  expect(screen.getByText(/2 of 3 parts recognized/)).toBeVisible();
  expect(screen.getByText(/A knee bent up to 80°/)).toBeVisible();
  const [plies, tendus] = [/pliés found/, /tendus found/].map((name) => screen.getByRole("region", { name }));
  expect(plies).toHaveTextContent("Your deepest plié bent about 40° more");
  expect(tendus).toHaveTextContent("your highest tendu was about 20° higher");
  expect(screen.getByText("In your pliés and tendus, the height or depth varied.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Gemini/ })).not.toBeInTheDocument(); // no key
});

test("a corrected name removes the feedback, because nothing was measured under it", async () => {
  await review(film(repeat(three(lift(25)))));
  expect(screen.getByRole("region", { name: "3 tendus found" })).toBeVisible();
  const label = screen.getByLabelText("Part 1 was");
  fireEvent.change(label, { target: { value: "battement" } });
  expect(parts()).toEqual(["Part 1: grand battement"]);
  expect(screen.getByText(/You named this one. It was not measured/)).toBeVisible();
  expect(screen.queryByRole("region", { name: /found/ })).not.toBeInTheDocument();
  expect(screen.getByText(/0 of 1 part recognized/)).toBeVisible();
  fireEvent.change(label, { target: { value: "other" } });
  expect(parts()).toEqual(["Part 1: not recognized"]);
  fireEvent.change(label, { target: { value: "tendu" } });
  expect(screen.getByRole("region", { name: "3 tendus found" })).toBeVisible();
});

test("when two movements match, the dancer decides", async () => {
  await review(film(repeat(three({ ...lift(25), rise: [0.3, 0.3] }))));
  expect(parts()[0]).toBe("Part 1: not recognized");
  expect(screen.getAllByText(/It could be/)[0]).toHaveTextContent(/relevé or tendu|tendu or relevé/);
  expect(screen.queryByRole("region", { name: /found/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Part 1 was"), { target: { value: "releve" } });
  expect(screen.getByRole("region", { name: /relevé/ })).toBeVisible();
});

test("stillness, an empty video and an unusable file are explained", async () => {
  const page = await review(film([[2000, {}]]));
  expect(screen.getByRole("heading", { name: "No movement was found" })).toBeVisible();
  page.unmount();
  const empty = film([[500, {}]]);
  await review({ ...empty, frames: empty.frames.map((f) => ({ ...f, landmarks: null })) });
  expect(screen.getByText("Nobody was found in this video.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "No movement was found" })).not.toBeInTheDocument();
  vi.mocked(openVideoFile).mockRejectedValueOnce(new VideoFileError("Too long."));
  await choose("Choose another video");
  expect(screen.getByRole("alert")).toHaveTextContent("Too long.");
});

test("Gemini is offered only when the server has a key", async () => {
  explanations = true;
  await review(film(repeat(three(releve(0.25)))));
  expect(screen.getByRole("button", { name: "Explain this with Gemini" })).toBeVisible();
});

test("every video is released, and another one starts fresh", async () => {
  const page = await review(film(repeat(three(plie(60)))));
  await choose("Choose another video");
  expect(revoke).toHaveBeenCalledWith("blob:1");
  expect(screen.getByRole("button", { name: "Review this video" })).toBeVisible();
  page.unmount();
  expect(revoke).toHaveBeenLastCalledWith("blob:2");
});
