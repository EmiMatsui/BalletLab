import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ApiError, type UserApi } from "../../services/api";
import { Explain, type MovementNote } from "./Explain";

const note = (changes: Partial<MovementNote> = {}): MovementNote => ({
  movement: "tendu",
  finding: "keep_height",
  kind: "focus",
  side: "left",
  severity: 0.5,
  amount: 15,
  unit: "degrees",
  count: 6,
  text: "Your last tendus were lower.",
  suggestion: "Do fewer.",
  examples: [0],
  ...changes,
});
const answer = { summary: "They got lower.", plan: ["Do 4."], model: "gemini-test", sent: ["6 tendus."] };
const explain = vi.fn();
const onSignedOut = vi.fn();
const show = (notes: MovementNote[]) => (
  <Explain api={{ explain } as unknown as UserApi} notes={notes} onSignedOut={onSignedOut} />
);
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => undefined);
};
const agree = () => fireEvent.click(screen.getByRole("checkbox"));

beforeEach(() => {
  explain.mockReset().mockResolvedValue(answer);
  onSignedOut.mockReset();
});

test("nothing is sent before the dancer has seen what it is and agreed", async () => {
  render(show([note()]));
  await click("Explain this with Gemini");
  expect(screen.getByText("Your last tendus were lower.")).toBeVisible();
  expect(screen.getByText(/people may read it/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Send to Gemini" })).toBeDisabled();
  expect(explain).not.toHaveBeenCalled();
  agree();
  await click("Send to Gemini");
  expect(explain.mock.calls[0]?.[0]).toEqual([
    { movement: "tendu", finding: "keep_height", kind: "focus", side: "left", amount: 15, unit: "degrees", count: 6 },
  ]);
  expect(screen.getByRole("status")).toHaveTextContent("They got lower.");
  expect(screen.getByText(/gemini-test/)).toHaveTextContent("can be wrong");
  expect(screen.getByText("6 tendus.")).toBeInTheDocument();
});

test("cancelling takes back the agreement and stops the request", async () => {
  explain.mockReturnValue(new Promise(() => undefined));
  render(show([note()]));
  await click("Explain this with Gemini");
  agree();
  await click("Send to Gemini");
  expect(screen.getByRole("button", { name: /Waiting/ })).toBeDisabled();
  await click("Cancel");
  expect((explain.mock.calls[0]?.[1] as AbortSignal).aborted).toBe(true);
  await click("Explain this with Gemini");
  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

test("other results need another agreement", async () => {
  const page = render(show([note()]));
  await click("Explain this with Gemini");
  agree();
  await click("Send to Gemini");
  page.rerender(show([note({ amount: 20 })]));
  expect(screen.queryByText("They got lower.")).not.toBeInTheDocument();
  await click("Explain this with Gemini");
  expect(screen.getByRole("button", { name: "Send to Gemini" })).toBeDisabled();
});

test("a problem is explained and can be tried again, and a lost sign-in is passed on", async () => {
  explain.mockRejectedValueOnce(new ApiError("COACH_BUSY", "The free limit is used up.", true));
  render(show([note()]));
  await click("Explain this with Gemini");
  agree();
  await click("Send to Gemini");
  expect(screen.getByRole("alert")).toHaveTextContent("The free limit is used up.");
  explain.mockRejectedValueOnce(new ApiError("TOKEN_EXPIRED", "Expired.", false));
  await click("Send to Gemini");
  expect(onSignedOut).toHaveBeenCalledWith("Expired.");
});

test("without results there is nothing to ask, and with many only the clearest are sent", async () => {
  const page = render(show([]));
  expect(page.container).toBeEmptyDOMElement();
  const many = Array.from({ length: 9 }, (_, n) => note({ severity: n / 10, count: n + 1, text: `Note ${n}` }));
  page.rerender(show(many));
  await click("Explain this with Gemini");
  agree();
  await click("Send to Gemini");
  expect((explain.mock.calls[0]?.[0] as { count: number }[]).map((f) => f.count)).toEqual([9, 8, 7, 6, 5, 4]);
});
