import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import { SettingsPage } from "./SettingsPage";

const profile = { experience_level: null, goals: ["Balance"], keep_raw_video: false, keep_derived_data: false };
const updateProfile = vi.fn();
const deleteAllAnalyses = vi.fn().mockResolvedValue(undefined);
const deleteAccount = vi.fn();
const onSignedOut = vi.fn();
let storage: boolean;

beforeEach(() => {
  storage = true;
  deleteAccount.mockReset().mockResolvedValue(undefined);
  onSignedOut.mockReset();
  updateProfile.mockReset().mockImplementation((changes: object) =>
    Promise.resolve({ ...profile, ...changes }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ video: { storage } }))),
  );
});

const open = async () => {
  const api = { getProfile: () => Promise.resolve(profile), updateProfile, deleteAllAnalyses, deleteAccount };
  render(<SettingsPage api={api as unknown as UserApi} onSignedOut={onSignedOut} />);
  await screen.findByRole("button", { name: "Save settings" });
};
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText("New goal"), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

test("changes are sent only on saving, and confirmed", async () => {
  await open();
  fireEvent.change(screen.getByLabelText("Experience"), { target: { value: "beginner" } });
  fireEvent.click(screen.getByLabelText(/Keep my videos/));
  fireEvent.click(screen.getByRole("button", { name: "Remove goal: Balance" }));
  type(" Turnout ");
  fireEvent.keyDown(screen.getByLabelText("New goal"), { key: "Enter" });
  expect(screen.getByRole("list", { name: "Your goals" })).toHaveTextContent("Turnout");
  type("Heels down"); // typed, but "Add goal" was not pressed
  expect(updateProfile).not.toHaveBeenCalled();
  save();
  expect(await screen.findByText("Settings saved.")).toBeVisible();
  expect(updateProfile).toHaveBeenCalledWith({
    experience_level: "beginner",
    goals: ["Turnout", "Heels down"],
    keep_raw_video: true,
    keep_derived_data: false, // a separate choice
  });
  type("x");
  expect(screen.queryByText("Settings saved.")).not.toBeInTheDocument();
});

test("saving measurements is off until chosen, and separate from videos", async () => {
  await open();
  const choice = screen.getByLabelText(/Save my plié measurements/);
  expect(choice).not.toBeChecked();
  fireEvent.click(choice);
  save();
  await screen.findByText("Settings saved.");
  expect(updateProfile).toHaveBeenCalledWith(
    expect.objectContaining({ keep_raw_video: false, keep_derived_data: true }),
  );
});

test("a goal is not added twice, or while Japanese text is being confirmed", async () => {
  await open();
  type("Balance");
  fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
  expect(screen.getAllByText("Balance")).toHaveLength(1);
  type("つま先");
  fireEvent.keyDown(screen.getByLabelText("New goal"), { key: "Enter", isComposing: true });
  expect(screen.getByLabelText("New goal")).toHaveValue("つま先");
});

test("a failed save keeps what was entered", async () => {
  updateProfile.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  await open();
  type("Turnout");
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("No connection.");
  expect(screen.getByLabelText("New goal")).toHaveValue("Turnout");
});

test("a server that cannot keep videos does not offer to", async () => {
  storage = false;
  await open();
  expect(screen.queryByLabelText(/Keep my videos/)).not.toBeInTheDocument();
  save();
  await screen.findByText("Settings saved.");
  expect(updateProfile.mock.calls[0]?.[0]).not.toHaveProperty("keep_raw_video");
});

test("deleting every measurement asks first and does not save the form", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Delete all my measurements" }));
  expect(deleteAllAnalyses).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  expect(await screen.findByText("Your measurements were deleted.")).toBeVisible();
  expect(deleteAllAnalyses).toHaveBeenCalledTimes(1);
  expect(updateProfile).not.toHaveBeenCalled();
});

const confirmAccount = async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  expect(screen.getByRole("group", { name: "Delete my account" })).toHaveTextContent(
    "sessions, measurements and kept videos will all be deleted. This cannot be undone.",
  );
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(deleteAccount).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
};

test("deleting the account asks first, then signs out", async () => {
  await confirmAccount();
  await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledWith("Your account was deleted."));
  expect(deleteAccount).toHaveBeenCalledTimes(1);
});

test("a failed account deletion does not claim success, and can be repeated", async () => {
  deleteAccount.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", "No connection.", true));
  await confirmAccount();
  expect(await screen.findByRole("alert")).toHaveTextContent("No connection.");
  expect(onSignedOut).not.toHaveBeenCalled();
  deleteAccount.mockRejectedValueOnce(new ApiError("TOKEN_EXPIRED", "Expired.", false));
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledWith("Expired."));
});
