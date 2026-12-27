import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import type { PlieAnalysis } from "../motion/plie";
import { SaveResults } from "./SaveResults";

const analysis: PlieAnalysis = {
  problem: null, legs: "both", standingBendDeg: 5, phases: [], repetitions: [],
};
const open = (saveAnalysis: ReturnType<typeof vi.fn>, onBusy = vi.fn()) => ({
  onBusy,
  page: render(
    <SaveResults
      api={{ saveAnalysis } as unknown as UserApi}
      attemptId="a1"
      analysis={analysis}
      onBusy={onBusy}
    />,
  ),
});

test("a failure is explained, and the same result can be sent again", async () => {
  const save = vi.fn().mockRejectedValueOnce(new ApiError("X", "No connection.", true));
  save.mockResolvedValue({});
  const { onBusy } = open(save);
  expect(onBusy).toHaveBeenLastCalledWith(true);
  expect(await screen.findByRole("alert")).toHaveTextContent("were not saved. No connection.");
  expect(onBusy).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole("button", { name: "Save again" }));
  expect(await screen.findByText(/measurements are saved/)).toBeVisible();
  expect(save.mock.calls[1]?.slice(0, 2)).toEqual(save.mock.calls[0]?.slice(0, 2));
});

test("leaving stops the request", async () => {
  const save = vi.fn().mockReturnValue(new Promise(() => undefined));
  const { page, onBusy } = open(save);
  await act(async () => undefined);
  page.unmount();
  expect((save.mock.calls[0]?.[2] as AbortSignal).aborted).toBe(true);
  expect(onBusy).toHaveBeenLastCalledWith(false);
});
