import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import fixtures from "../../../../shared/test_fixtures/plie.json";
import { findPoses, type Landmark, type Poses } from "../motion/poses";
import { film, lift, repeat } from "../motion/testBody";
import { openVideoFile, VideoFileError } from "../../shared/videoFile";
import { MAX_RECORDING_S } from "./CameraStage";
import { COUNTDOWN_S, PracticePage } from "./PracticePage";

vi.mock("../../shared/videoFile", async (original) => ({
  ...(await original<typeof import("../../shared/videoFile")>()),
  openVideoFile: vi.fn(), // jsdom cannot read videos; the browser tests cover this
}));

vi.mock("../motion/poses", async (original) => ({
  ...(await original<typeof import("../motion/poses")>()),
  findPoses: vi.fn(),
}));
const coach = vi.hoisted((): { settle: (settled: boolean) => void } => ({ settle: () => undefined }));
vi.mock("../coach/LiveCoach", () => ({
  LiveCoach: ({ onSettled }: { onSettled: (settled: boolean) => void }) => {
    coach.settle = onSettled;
    return <p>Live coach</p>;
  },
}));

const video = { storage: true, max_bytes: 200_000_000, max_seconds: 60 };

class FakeTrack extends EventTarget {
  readyState = "live";
  stop = vi.fn(() => {
    this.readyState = "ended";
  });
  unplug() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

class FakeRecorder extends EventTarget {
  static latest: FakeRecorder;
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "video/mp4";
  captured = "video";
  constructor() {
    super();
    FakeRecorder.latest = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([this.captured]) }));
    this.dispatchEvent(new Event("stop"));
  }
}

let track: FakeTrack;
let api: { [K in keyof UserApi]: ReturnType<typeof vi.fn> };
const getUserMedia = vi.fn();
const onSignedOut = vi.fn();
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  track = new FakeTrack();
  getUserMedia.mockReset().mockImplementation(() => {
    const tracks = [track]; // each stream keeps its own camera
    return Promise.resolve({ getTracks: () => tracks, getVideoTracks: () => tracks });
  });
  vi.mocked(openVideoFile).mockReset().mockResolvedValue("blob:file");
  let attempt = 0;
  api = {
    getMe: vi.fn(),
    deleteAccount: vi.fn(),
    createSession: vi.fn().mockResolvedValue({ id: "session" }),
    completeSession: vi.fn().mockResolvedValue({}),
    startAttempt: vi.fn(() => Promise.resolve({ id: `attempt-${++attempt}` })),
    completeAttempt: vi.fn().mockResolvedValue({}),
    discardAttempt: vi.fn().mockResolvedValue({}),
    getProfile: vi.fn().mockResolvedValue({ keep_raw_video: false, goals: ["Balance"] }),
    updateProfile: vi.fn((changes: object) => Promise.resolve(changes)),
    listSessions: vi.fn(),
    getSession: vi.fn(),
    deleteSession: vi.fn(),
    listAttempts: vi.fn(),
    getVideo: vi.fn(),
    registerVideo: vi.fn().mockResolvedValue({ id: "asset" }),
    sendVideo: vi.fn().mockResolvedValue({}),
    saveAnalysis: vi.fn().mockResolvedValue({}),
    deleteAnalysis: vi.fn(),
    explain: vi.fn(),
    getProgress: vi.fn(),
    deleteAllAnalyses: vi.fn(),
    deleteVideo: vi.fn().mockResolvedValue(undefined),
  };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) =>
      Promise.resolve(
        Response.json(
          path.endsWith("/capabilities") ? { video, coach: { explanations: false } } : {
                items: [
                  { id: "battement-id", slug: "battement" },
                  { id: "plie-id", slug: "plie" },
                  { id: "tendu-id", slug: "tendu" },
                ],
              },
        ),
      ),
    ),
  );
  URL.createObjectURL = vi.fn(() => "blob:video");
  URL.revokeObjectURL = revokeObjectURL;
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

const advance = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const click = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await advance(0);
};
const open = () => render(<PracticePage api={api as unknown as UserApi} onSignedOut={onSignedOut} />);
const record = async () => {
  await click("Start recording");
  await advance(COUNTDOWN_S);
};

test("records, reviews, repeats and finishes", async () => {
  open();
  await advance(0);
  expect(document.querySelector("#goals option")).toHaveValue("Balance"); // from Settings
  expect(getUserMedia).not.toHaveBeenCalled(); // only after the dancer asks for it
  fireEvent.change(screen.getByLabelText(/work on/), { target: { value: " Heels down " } });
  await click("Turn on camera");
  expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({ audio: false });

  await click("Start recording");
  expect(screen.getByRole("status")).toHaveTextContent(String(COUNTDOWN_S));
  expect(api.startAttempt).not.toHaveBeenCalled();
  await advance(COUNTDOWN_S);
  expect(api.createSession).toHaveBeenCalledWith(
    { mode: "technique_lab", technique_id: "plie-id", goal: "Heels down" },
    expect.stringMatching(/^[0-9a-f-]{36}$/),
  );
  await advance(3);
  expect(screen.getByRole("timer")).toHaveTextContent("0:03");

  await click("Stop");
  expect(screen.getByLabelText("Your video")).toHaveAttribute("src", "blob:video");
  expect(api.completeAttempt).toHaveBeenCalledWith("attempt-1");

  await click("Record again");
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:video");
  await advance(COUNTDOWN_S);
  await click("Stop");
  expect(api.createSession).toHaveBeenCalledTimes(1);
  expect(api.completeAttempt).toHaveBeenLastCalledWith("attempt-2");

  await click("Finish practice");
  expect(api.completeSession).toHaveBeenCalledWith("session");
  expect(track.stop).toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("2 attempts noted");
});

test.each([
  ["NotAllowedError", "Camera access is blocked"],
  ["NotFoundError", "No camera was found"],
  ["NotReadableError", "used by another app"],
  ["AbortError", "could not be started"],
])("explains %s and lets the dancer try again", async (name, message) => {
  getUserMedia.mockRejectedValueOnce(new DOMException("", name));
  open();
  await click("Turn on camera");
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  await click("Turn on camera");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Start recording" })).toBeVisible();
});

test("explains that an insecure page cannot use the camera", async () => {
  Reflect.deleteProperty(navigator, "mediaDevices");
  open();
  await click("Turn on camera");
  expect(screen.getByRole("alert")).toHaveTextContent("https");
});

test("stops by itself at the time limit", async () => {
  open();
  await click("Turn on camera");
  await record();
  await advance(MAX_RECORDING_S + 1);
  expect(screen.getByLabelText("Your video")).toBeVisible();
  expect(api.completeAttempt).toHaveBeenCalledTimes(1);
});

test("cancelling the countdown records nothing", async () => {
  open();
  await click("Turn on camera");
  await click("Start recording");
  await click("Cancel");
  await advance(COUNTDOWN_S * 2);
  expect(api.startAttempt).not.toHaveBeenCalled();
});

test("discarding keeps no video", async () => {
  open();
  await click("Turn on camera");
  await record();
  await click("Discard");
  expect(api.discardAttempt).toHaveBeenCalledWith("attempt-1");
  expect(api.completeAttempt).not.toHaveBeenCalled();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Start recording" })).toBeVisible();
});

test("leaving while recording turns the camera off and discards the attempt", async () => {
  const page = open();
  await click("Turn on camera");
  await record();
  page.unmount();
  expect(track.stop).toHaveBeenCalled();
  expect(api.discardAttempt).toHaveBeenCalledWith("attempt-1");
  await advance(1);
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test("leaving during the permission question does not leave the camera on", async () => {
  const page = open();
  fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  page.unmount();
  await advance(0);
  expect(track.stop).toHaveBeenCalled();
});

test("leaving while the attempt is being created discards it", async () => {
  let answer: (value: { id: string }) => void = () => undefined;
  api.startAttempt.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const page = open();
  await click("Turn on camera");
  await record();
  page.unmount();
  answer({ id: "late" });
  await advance(0);
  expect(api.discardAttempt).toHaveBeenCalledWith("late");
});

test("a failed save keeps the video and can be retried", async () => {
  api.completeAttempt.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  open();
  await click("Turn on camera");
  await record();
  await click("Stop");
  expect(screen.getByRole("alert")).toHaveTextContent("No connection.");
  expect(screen.getByLabelText("Your video")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Record again" })).not.toBeInTheDocument();
  await click("Save attempt again");
  expect(screen.getByRole("status")).toHaveTextContent("Attempt 1 noted");
});

test("a server problem before recording is explained, and nothing is recorded", async () => {
  api.startAttempt.mockRejectedValueOnce(new ApiError("DATABASE_UNAVAILABLE", "Server down.", true));
  open();
  await click("Turn on camera");
  await record();
  expect(screen.getByRole("alert")).toHaveTextContent("Server down.");
  expect(screen.getByRole("button", { name: "Start recording" })).toBeVisible();
});

test("an expired sign-in returns to the sign-in page", async () => {
  api.createSession.mockRejectedValueOnce(new ApiError("TOKEN_EXPIRED", "Expired.", false));
  open();
  await click("Turn on camera");
  await record();
  expect(onSignedOut).toHaveBeenCalledWith("Expired.");
});

test("an unplugged camera is explained, and a recording in progress is kept", async () => {
  open();
  await click("Turn on camera");
  await record();
  act(() => {
    track.unplug();
    FakeRecorder.latest.stop(); // browsers stop the recorder when its track ends
  });
  await advance(0);
  expect(screen.getByLabelText("Your video")).toBeVisible();

  track = new FakeTrack();
  await click("Record again"); // reopens the camera first
  expect(getUserMedia).toHaveBeenCalledTimes(2);
  act(() => track.unplug());
  expect(screen.getByRole("alert")).toHaveTextContent("disconnected");
  expect(screen.getByRole("button", { name: "Turn on camera" })).toBeVisible();
  await click("Finish practice"); // possible even without a camera
  expect(api.completeSession).toHaveBeenCalledWith("session");
});

test("an empty recording is not counted as an attempt", async () => {
  open();
  await click("Turn on camera");
  await record();
  FakeRecorder.latest.captured = "";
  await click("Stop");
  expect(screen.getByRole("alert")).toHaveTextContent("No video was captured");
  expect(api.discardAttempt).toHaveBeenCalledWith("attempt-1");
});

const file = new File(["video"], "plie.mov", { type: "video/quicktime" });
const choose = async () => {
  fireEvent.change(screen.getByLabelText("Choose a video from this device"), { target: { files: [file] } });
  await advance(0);
};

test("a chosen video is reviewed, and not sent by default", async () => {
  open();
  await advance(0);
  expect(screen.getByLabelText(/Keep my videos/)).not.toBeChecked();
  await choose();
  expect(api.startAttempt).toHaveBeenCalledWith("session", "upload");
  expect(screen.getByLabelText("Your video")).toHaveAttribute("src", "blob:file");
  expect(screen.getByRole("status")).toHaveTextContent("without its video");
  expect(api.registerVideo).not.toHaveBeenCalled();
  expect(getUserMedia).not.toHaveBeenCalled();
  await click("Another attempt");
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:file");
  expect(screen.getByLabelText("Choose a video from this device")).toBeVisible();
});

test("a refused file is explained and creates no attempt", async () => {
  vi.mocked(openVideoFile).mockRejectedValueOnce(new VideoFileError("Too long."));
  open();
  await advance(0);
  await choose();
  expect(screen.getByRole("alert")).toHaveTextContent("Too long.");
  expect(api.createSession).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Choose a video from this device")).toBeEnabled();
});

test("trying again repeats the key, and a changed goal gets a new one", async () => {
  const lost = new ApiError("NETWORK_ERROR", "No connection.", true);
  api.createSession.mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
  open();
  await advance(0);
  await choose();
  expect(screen.getByRole("alert")).toHaveTextContent("No connection.");
  await choose();
  fireEvent.change(screen.getByLabelText(/work on/), { target: { value: "Balance" } });
  await choose();
  const [first, second, third] = api.createSession.mock.calls.map((call) => call[1] as string);
  expect(second).toBe(first);
  expect(third).not.toBe(first);
  expect(screen.getByRole("status")).toHaveTextContent("Attempt 1 noted");
});

const stillRunning = new ApiError("ATTEMPT_IN_PROGRESS", "Finish the attempt first.", false);
const leftOver = {
  items: [
    { id: "done", status: "completed" },
    { id: "left-over", status: "in_progress" },
  ],
};

test("trying again clears an attempt whose start was never confirmed", async () => {
  api.startAttempt
    .mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true))
    .mockRejectedValueOnce(stillRunning);
  api.listAttempts.mockResolvedValue(leftOver);
  open();
  await advance(0);
  await choose();
  expect(screen.getByRole("alert")).toHaveTextContent("No connection.");
  expect(screen.getByLabelText(/work on/)).toBeDisabled(); // the session already has its goal
  await choose();
  expect(api.discardAttempt.mock.calls).toEqual([["left-over"]]);
  expect(api.createSession).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status")).toHaveTextContent("Attempt 1 noted");
});

test("practice can be finished after an unconfirmed start", async () => {
  api.startAttempt.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  api.completeSession.mockRejectedValueOnce(stillRunning);
  api.listAttempts.mockResolvedValue(leftOver);
  open();
  await advance(0);
  await choose();
  await click("Finish practice");
  expect(api.discardAttempt.mock.calls).toEqual([["left-over"]]);
  expect(screen.getByRole("heading", { name: "Practice finished" })).toBeVisible();
});

test("practice can be finished after a discard that never arrived", async () => {
  api.discardAttempt.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  api.completeSession.mockRejectedValueOnce(stillRunning);
  api.listAttempts.mockResolvedValue({ items: [{ id: "attempt-1", status: "in_progress" }] });
  open();
  await click("Turn on camera");
  await record();
  await click("Discard");
  await click("Finish practice");
  expect(api.discardAttempt.mock.calls).toEqual([["attempt-1"], ["attempt-1"]]);
  expect(screen.getByRole("heading", { name: "Practice finished" })).toBeVisible();
});

test("clearing an attempt is tried once, then the problem is shown", async () => {
  api.startAttempt.mockRejectedValue(stillRunning);
  api.listAttempts.mockResolvedValue(leftOver);
  open();
  await advance(0);
  await choose();
  expect(api.startAttempt).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("alert")).toHaveTextContent("Finish the attempt first.");
});

test("with keeping turned on, a video is sent and can be deleted", async () => {
  open();
  await advance(0);
  fireEvent.click(screen.getByLabelText(/Keep my videos/));
  await advance(0);
  expect(api.updateProfile).toHaveBeenCalledWith({ keep_raw_video: true });
  expect(screen.getByText(/are sent to the server/)).toBeVisible();
  await choose();
  expect(api.registerVideo.mock.calls[0]?.slice(0, 3)).toEqual([
    "attempt-1",
    "video/quicktime",
    file.size,
  ]);
  expect(api.sendVideo.mock.calls[0]?.slice(0, 2)).toEqual(["asset", file]);
  expect(screen.getByText("Your video is kept on the server.")).toBeVisible();
  await click("Delete it from the server");
  expect(api.deleteVideo).toHaveBeenCalledWith("asset");
  expect(screen.getByText(/was deleted from the server/)).toBeVisible();
});

test("camera recordings follow the same choice", async () => {
  api.getProfile.mockResolvedValue({ keep_raw_video: true, goals: [] });
  open();
  await advance(0);
  await click("Turn on camera");
  await record();
  await click("Stop");
  expect(api.registerVideo.mock.calls[0]?.[1]).toBe("video/mp4");
  expect(api.sendVideo).toHaveBeenCalledTimes(1);
});

test("a failed upload is explained and can be sent again", async () => {
  api.getProfile.mockResolvedValue({ keep_raw_video: true, goals: [] });
  api.sendVideo.mockRejectedValueOnce(new ApiError("VIDEO_CHECK_FAILED", "Could not check.", true));
  open();
  await advance(0);
  await choose();
  expect(screen.getByRole("alert")).toHaveTextContent("was not kept. Could not check.");
  await click("Send again");
  expect(screen.getByText("Your video is kept on the server.")).toBeVisible();
});

test("leaving stops an upload, and other buttons wait for it", async () => {
  api.getProfile.mockResolvedValue({ keep_raw_video: true, goals: [] });
  api.sendVideo.mockReturnValue(new Promise(() => undefined));
  const page = open();
  await advance(0);
  await choose();
  expect(screen.getByRole("button", { name: "Finish practice" })).toBeDisabled();
  const signal = api.sendVideo.mock.calls[0]?.[2] as AbortSignal;
  expect(signal.aborted).toBe(false);
  page.unmount();
  expect(signal.aborted).toBe(true);
});

test("if settings cannot be loaded, nothing is ever sent", async () => {
  api.getProfile.mockRejectedValue(new ApiError("NETWORK_ERROR", "No connection.", true));
  open();
  await advance(0);
  expect(screen.getByRole("alert")).toHaveTextContent("Nothing will be saved except your attempts");
  await click("Turn on camera");
  await record();
  await click("Stop");
  expect(api.registerVideo).not.toHaveBeenCalled();
});

test("finishing turns the camera off at once and survives a server problem", async () => {
  let refuse: (error: ApiError) => void = () => undefined;
  api.completeSession.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
  open();
  await click("Turn on camera");
  await record();
  await click("Stop");
  await click("Finish practice");
  expect(track.stop).toHaveBeenCalled();
  expect(screen.getByText("Finishing…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Finish practice" })).toBeDisabled();

  refuse(new ApiError("NETWORK_ERROR", "No connection.", true));
  await advance(0);
  expect(screen.getByRole("alert")).toHaveTextContent("No connection.");
  expect(screen.getByLabelText("Your video")).toBeVisible();
  await click("Finish practice");
  expect(screen.getByRole("heading", { name: "Practice finished" })).toBeVisible();
});

/** The two sample pliés, played this many times in a row. */
function filmed(times: number, hidden: number[] = []): Poses {
  const found = fixtures.cases.find((c) => c.name === "two noisy pliés");
  if (!found) throw new Error("fixture is missing");
  const frames = found.frames as unknown as [number, Record<string, [number, number, number]>][];
  const length = (frames.at(-1)?.[0] ?? 0) + 67;
  return {
    width: found.width,
    height: found.height,
    frames: Array.from({ length: times }, (_, round) =>
      frames.map(([ms, marks]) => {
        const landmarks: Landmark[] = [];
        for (const [id, [x, y, visibility]] of Object.entries(marks)) {
          landmarks[Number(id)] = { x, y, visibility: hidden.includes(Number(id)) ? 0 : visibility };
        }
        return { timestampMs: ms + round * length, landmarks };
      }),
    ).flat(),
  };
}
const measureNext = async (poses: Poses) => {
  vi.mocked(findPoses).mockResolvedValueOnce(poses);
  await click("Find my pliés");
};
const allowSaving = () =>
  api.getProfile.mockResolvedValue({ keep_raw_video: false, keep_derived_data: true, goals: [] });

test("measurements are not sent without permission", async () => {
  open();
  await advance(0);
  await choose();
  await measureNext(filmed(1));
  expect(screen.getByRole("heading", { name: "2 pliés found" })).toBeVisible();
  expect(screen.getByText("Your measurements are not saved.")).toBeVisible();
  expect(api.saveAnalysis).not.toHaveBeenCalled();
});

test("with permission, only the pliés are sent, for the right attempt, and buttons wait", async () => {
  allowSaving();
  let finish: () => void = () => undefined;
  api.saveAnalysis.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
  open();
  await advance(0);
  await choose();
  await measureNext(filmed(1));
  const [attempt, result] = api.saveAnalysis.mock.calls[0] ?? [];
  expect(attempt).toBe("attempt-1");
  expect(Object.keys(result as object).sort()).toEqual([
    "engine_version", "legs", "model_version", "repetitions",
  ]);
  expect(screen.getByRole("button", { name: "Finish practice" })).toBeDisabled();
  finish();
  await advance(0);
  expect(screen.getByText(/Your measurements are saved/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Finish practice" })).toBeEnabled();
  expect(api.saveAnalysis).toHaveBeenCalledTimes(1);
});

test("measurements wait until the server knows the attempt has ended", async () => {
  allowSaving();
  api.completeAttempt.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  open();
  await advance(0);
  await choose();
  await measureNext(filmed(1));
  expect(api.saveAnalysis).not.toHaveBeenCalled();
  await click("Save attempt again");
  expect(api.saveAnalysis).toHaveBeenCalledTimes(1);
});

test("nothing is saved when nothing could be measured", async () => {
  allowSaving();
  open();
  await advance(0);
  await choose();
  await measureNext(filmed(1, [25, 26]));
  expect(screen.getByText("There was nothing to save.")).toBeVisible();
  expect(api.saveAnalysis).not.toHaveBeenCalled();
});

test("an attempt is compared only with an earlier one of enough pliés from the same side", async () => {
  open();
  await advance(0);
  const attempt = async (poses: Poses) => {
    await choose();
    await measureNext(poses);
    const compared = screen.queryByText(/Compared with your last measured attempt/) !== null;
    await click("Another attempt");
    return compared;
  };
  expect(await attempt(filmed(1))).toBe(false); // two pliés
  expect(await attempt(filmed(2))).toBe(false); // the one before was too short
  expect(await attempt(filmed(2, [25]))).toBe(false); // another side
  expect(await attempt(filmed(2))).toBe(true); // the last one from this side
});

test("the countdown waits for the coach, but not for one that failed", async () => {
  open();
  await advance(0);
  fireEvent.click(screen.getByLabelText(/Coach me while I record/));
  await click("Turn on camera");
  await click("Start recording");
  await advance(COUNTDOWN_S * 3);
  expect(screen.getByLabelText(`Recording in ${COUNTDOWN_S}`)).toBeVisible();
  expect(api.startAttempt).not.toHaveBeenCalled();
  coach.settle(true); // also called when it gives up
  await advance(COUNTDOWN_S);
  expect(screen.getByRole("timer")).toBeVisible();
});

test("a new suggestion fills in the goal, but never interrupts a recording", async () => {
  const page = (focus: "tempo" | "same_depth" | null) => (
    <PracticePage api={api as unknown as UserApi} focus={focus} onSignedOut={onSignedOut} />
  );
  const { rerender } = render(page("tempo"));
  await advance(0);
  expect(screen.getByLabelText(/work on/)).toHaveValue("Keep a steady tempo");
  rerender(page("same_depth"));
  expect(screen.getByLabelText(/work on/)).toHaveValue("Make every plié the same depth");
  await choose();
  rerender(page(null));
  rerender(page("tempo"));
  expect(screen.getByLabelText("Your video")).toBeVisible();
  expect(revokeObjectURL).not.toHaveBeenCalled();
  await click("Another attempt");
  expect(screen.getByLabelText(/work on/)).toHaveValue("Make every plié the same depth");
});

test("another movement is measured, but not saved or coached live", async () => {
  api.getProfile.mockResolvedValue({ keep_raw_video: false, keep_derived_data: true, goals: [] });
  vi.mocked(findPoses).mockResolvedValue(film(repeat([lift(38), lift(20), lift(38)])));
  open();
  await advance(0);
  fireEvent.click(screen.getByLabelText(/Coach me while I record/));
  fireEvent.change(screen.getByLabelText("Which movement?"), { target: { value: "tendu" } });
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Practice a tendu");
  expect(screen.queryByLabelText(/Coach me while I record/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/Save my plié measurements/)).not.toBeInTheDocument();
  await click("Turn on camera");
  await record(); // does not wait for the coach, which is off
  await click("Stop");
  expect(api.createSession.mock.calls[0]?.[0]).toMatchObject({ technique_id: "tendu-id" });
  await click("Find my tendus");
  expect(screen.getByRole("heading", { name: "3 tendus found" })).toBeVisible();
  expect(screen.getByText(/your highest tendu was about 20° higher/)).toBeVisible();
  expect(screen.getByText("Your measurements are not saved.")).toBeVisible();
  expect(api.saveAnalysis).not.toHaveBeenCalled();
});

test("the movement cannot change during a practice", async () => {
  open();
  await advance(0);
  await choose();
  await click("Another attempt");
  expect(screen.getByLabelText("Which movement?")).toBeDisabled();
});

test("hidden legs give no feedback for any movement", async () => {
  const poses = film(repeat([lift(38), lift(20), lift(38)]));
  poses.frames.forEach(({ landmarks }, n) => {
    if (landmarks?.[28] && n % 2) landmarks[28].visibility = 0;
  });
  vi.mocked(findPoses).mockResolvedValue(poses);
  open();
  await advance(0);
  fireEvent.change(screen.getByLabelText("Which movement?"), { target: { value: "tendu" } });
  await choose();
  await click("Find my tendus");
  expect(screen.getByText(/nothing was measured/)).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
