import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import { COUNTDOWN_S, MAX_RECORDING_S, PracticePage } from "./PracticePage";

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
  let attempt = 0;
  api = {
    getMe: vi.fn(),
    createSession: vi.fn().mockResolvedValue({ id: "session" }),
    completeSession: vi.fn().mockResolvedValue({}),
    startAttempt: vi.fn(() => Promise.resolve({ id: `attempt-${++attempt}` })),
    completeAttempt: vi.fn().mockResolvedValue({}),
    discardAttempt: vi.fn().mockResolvedValue({}),
  };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ items: [{ id: "plie-id", slug: "plie" }] }))),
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
  expect(getUserMedia).not.toHaveBeenCalled(); // only after the dancer asks for it
  fireEvent.change(screen.getByLabelText(/work on/), { target: { value: " Heels down " } });
  await click("Turn on camera");
  expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({ audio: false });

  await click("Start recording");
  expect(screen.getByRole("status")).toHaveTextContent(String(COUNTDOWN_S));
  expect(api.startAttempt).not.toHaveBeenCalled();
  await advance(COUNTDOWN_S);
  expect(api.createSession).toHaveBeenCalledWith({
    mode: "technique_lab",
    technique_id: "plie-id",
    goal: "Heels down",
  });
  await advance(3);
  expect(screen.getByRole("timer")).toHaveTextContent("0:03");

  await click("Stop");
  expect(screen.getByLabelText("Your recording")).toHaveAttribute("src", "blob:video");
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
  expect(screen.getByRole("status")).toHaveTextContent("2 attempts recorded");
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
  expect(screen.getByLabelText("Your recording")).toBeVisible();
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
  expect(screen.getByLabelText("Your recording")).toBeVisible();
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
  expect(screen.getByLabelText("Your recording")).toBeVisible();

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
