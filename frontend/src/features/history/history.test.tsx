import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import { SessionPage } from "./SessionPage";
import { SessionsPage } from "./SessionsPage";

const session = {
  id: "s1",
  mode: "technique_lab",
  technique_id: "plie-id",
  goal: "Heels down",
  status: "completed",
  created_at: "2026-12-20T10:00:00Z",
  attempt_count: 1,
  video_count: 2,
};
const video = { id: "v1", duration_ms: 12_300, size_bytes: 3_400_000 };
const attempts = [
  { id: "a1", ordinal: 1, input_source: "upload", status: "completed", video },
  { id: "a2", ordinal: 2, input_source: "camera", status: "completed", video: null },
];

let api: Record<string, ReturnType<typeof vi.fn>>;
const onSignedOut = vi.fn();
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = "";
  api = {
    listSessions: vi.fn().mockResolvedValue({ items: [session], next_cursor: null }),
    getSession: vi.fn().mockResolvedValue(session),
    listAttempts: vi.fn().mockResolvedValue({ items: attempts }),
    getVideo: vi.fn().mockResolvedValue(new Blob(["video"])),
    deleteVideo: vi.fn().mockResolvedValue(undefined),
    deleteAnalysis: vi.fn().mockResolvedValue(undefined),
    deleteSession: vi.fn().mockResolvedValue(undefined),
    discardAttempt: vi.fn().mockResolvedValue({}),
    completeSession: vi.fn().mockResolvedValue({}),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ items: [{ id: "plie-id", name: "Plié" }] }))),
  );
  URL.createObjectURL = vi.fn(() => "blob:kept");
  URL.revokeObjectURL = revokeObjectURL;
});

const userApi = () => api as unknown as UserApi;
const openList = () => render(<SessionsPage api={userApi()} onSignedOut={onSignedOut} />);
const openSession = () =>
  render(<SessionPage api={userApi()} sessionId="s1" onSignedOut={onSignedOut} />);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("lists sessions in English with their counts", async () => {
  openList();
  const link = await screen.findByRole("link", { name: /^Plié, Dec 20, 2026/ });
  expect(link).toHaveAttribute("href", "#/sessions/s1");
  expect(screen.getByRole("listitem")).toHaveTextContent("Finished · 1 attempt · 2 kept videos");
  expect(screen.queryByRole("button", { name: "Show older sessions" })).not.toBeInTheDocument();
});

test("an empty history points to practice", async () => {
  api.listSessions?.mockResolvedValue({ items: [], next_cursor: null });
  openList();
  expect(await screen.findByText("You have no sessions yet.")).toBeVisible();
  expect(screen.getByRole("link", { name: "Start practicing" })).toBeVisible();
});

test("older sessions are added, and a failure keeps what is shown", async () => {
  api.listSessions
    ?.mockResolvedValueOnce({ items: [session], next_cursor: "older" })
    .mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true))
    .mockResolvedValueOnce({ items: [{ ...session, id: "s0" }], next_cursor: null });
  openList();
  fireEvent.click(await screen.findByRole("button", { name: "Show older sessions" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No connection.");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  click("Show older sessions");
  await vi.waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
  expect(api.listSessions).toHaveBeenLastCalledWith("older");
});

test("a failed load can be retried, and an expired sign-in signs out", async () => {
  api.listSessions?.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  openList();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("listitem")).toBeVisible();

  api.getSession?.mockRejectedValueOnce(new ApiError("TOKEN_EXPIRED", "Expired.", false));
  openSession();
  await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledWith("Expired."));
});

test("a kept video is fetched only when asked for, and released on leaving", async () => {
  const page = openSession();
  expect(await screen.findByText("Kept video: 12 s, 3.4 MB")).toBeVisible();
  expect(api.getVideo).not.toHaveBeenCalled();
  click("Watch video");
  expect(await screen.findByLabelText("Kept video")).toHaveAttribute("src", "blob:kept");
  page.unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:kept");
});

test("leaving while a video loads stops it", async () => {
  api.getVideo?.mockReturnValue(new Promise(() => undefined));
  const page = openSession();
  await screen.findByText(/Kept video:/);
  click("Watch video");
  const signal = api.getVideo?.mock.calls[0]?.[1] as AbortSignal;
  page.unmount();
  expect(signal.aborted).toBe(true);
});

test("deleting a video asks first, and cancelling deletes nothing", async () => {
  openSession();
  await screen.findByText(/Kept video:/);
  click("Delete video");
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  click("Cancel");
  expect(api.deleteVideo).not.toHaveBeenCalled();

  click("Delete video");
  api.listAttempts?.mockResolvedValue({ items: attempts.map((a) => ({ ...a, video: null })) });
  click("Yes, delete");
  await vi.waitFor(() => expect(screen.queryByText(/Kept video:/)).not.toBeInTheDocument());
  expect(api.deleteVideo).toHaveBeenCalledWith("v1");
  expect(await screen.findByRole("heading", { name: "Attempt 1" })).toBeVisible();
});

const analysis = {
  id: "r1",
  created_at: "2026-12-20T10:05:00Z",
  engine_version: "1",
  legs: "both",
  repetitions: [
    { start_ms: 1000, bottom_start_ms: 1840, bottom_end_ms: 2000, end_ms: 3100, max_bend_deg: 58.2 },
  ],
};

test("saved measurements are shown with where they came from, and can be deleted", async () => {
  api.listAttempts?.mockResolvedValueOnce({ items: [{ ...attempts[0], analysis }, attempts[1]] });
  openSession();
  expect(await screen.findByRole("heading", { name: "1 plié found" })).toBeVisible();
  const cells = screen.getAllByRole("cell").map((cell) => cell.textContent);
  expect(cells).toEqual(["60°", "0.8 s", "0.2 s", "1.1 s"]);
  expect(screen.getByText(/Measured in your browser on Dec 20, 2026.*version 1 /)).toBeVisible();
  expect(screen.getByText(/not been checked against real dancers/)).toBeVisible();
  click("Delete session");
  expect(screen.getByText(/2 attempts, 1 saved result and 1 kept video will be/)).toBeVisible();
  click("Cancel");
  click("Delete measurements");
  expect(api.deleteAnalysis).not.toHaveBeenCalled();
  click("Yes, delete");
  await vi.waitFor(() => expect(screen.queryByRole("table")).not.toBeInTheDocument());
  expect(api.deleteAnalysis).toHaveBeenCalledWith("r1");
});

test("deleting a session says what is lost and returns to the list", async () => {
  api.deleteSession?.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  openSession();
  await screen.findByText(/Kept video:/);
  click("Delete session");
  const question = within(screen.getByRole("group", { name: "Delete session" }));
  expect(question.getByText(/2 attempts and 1 kept video will be deleted/)).toBeVisible();
  click("Yes, delete");
  expect(await question.findByRole("alert")).toHaveTextContent("No connection.");
  expect(window.location.hash).toBe("");
  click("Yes, delete");
  await vi.waitFor(() => expect(window.location.hash).toBe("#/sessions"));
});

test("a session left open by a crash can be finished", async () => {
  api.getSession?.mockResolvedValueOnce({ ...session, status: "active" });
  api.listAttempts?.mockResolvedValueOnce({
    items: [attempts[1], { ...attempts[1], id: "a3", ordinal: 3, status: "in_progress" }],
  });
  openSession();
  fireEvent.click(await screen.findByRole("button", { name: "Finish this session" }));
  await vi.waitFor(() => expect(api.completeSession).toHaveBeenCalledWith("s1"));
  expect(api.discardAttempt?.mock.calls).toEqual([["a3"]]);
  await act(async () => undefined);
  expect(await screen.findByText(/Finished$/, { selector: "main > p" })).toBeVisible();
});
