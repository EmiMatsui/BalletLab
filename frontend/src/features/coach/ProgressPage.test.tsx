import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { UserApi } from "../../services/api";
import { ProgressPage } from "./ProgressPage";

/** One saved attempt. Each plié is [knee bend, seconds]. */
const item = (n: number, plies: [number, number][], changed = {}) => ({
  session_id: `00000000-0000-0000-0000-00000000000${n}`,
  attempt_ordinal: n,
  practiced_at: `2026-12-1${n}T10:00:00Z`,
  goal: null,
  analysis: {
    execution_mode: "browser",
    engine_version: "1",
    model_version: "m",
    legs: "both",
    repetitions: plies.map(([bend, s], i) => ({
      start_ms: i * 9000,
      bottom_start_ms: i * 9000 + s * 500,
      bottom_end_ms: i * 9000 + s * 500,
      end_ms: i * 9000 + s * 1000,
      max_bend_deg: bend,
    })),
    ...changed,
  },
});
const open = (items: object[], profile: object = {}) => {
  const api = {
    getProgress: () => Promise.resolve({ items }),
    getProfile: () => Promise.resolve({ goals: [], keep_derived_data: true, ...profile }),
  };
  render(<ProgressPage api={api as unknown as UserApi} onSignedOut={vi.fn()} />);
};
const uneven: [number, number][] = [[60, 2], [80, 2], [60, 2]];
const rushed: [number, number][] = [[60, 2], [60, 3], [60, 2]];

test("advice comes with its evidence, and another can be chosen", async () => {
  open([item(4, uneven), item(3, rushed), item(2, uneven)]);
  const card = within(await screen.findByRole("region", { name: /What to work on next/ }));
  expect(card.getByRole("heading")).toHaveTextContent("the same depth every time");
  expect(card.getByText(/in 2 of your last 3 measured attempts/)).toBeVisible();
  expect(card.getAllByRole("link", { name: /attempt/ })[0]).toHaveAttribute(
    "href",
    "#/sessions/00000000-0000-0000-0000-000000000004",
  );
  expect(card.getByRole("link", { name: "Practice this" })).toHaveAttribute(
    "href",
    "#/practice?focus=same_depth",
  );
  fireEvent.click(card.getByRole("button", { name: "Suggest something else" }));
  expect(card.getByRole("heading")).toHaveTextContent("a steady tempo");
});

test("trends run from oldest to newest, and the table has the same numbers", async () => {
  open([item(3, rushed), item(2, uneven), item(1, uneven, { engine_version: "0" })]);
  expect(
    await screen.findByRole("img", { name: "Difference in depth, from 20° to 0° over 2 attempts" }),
  ).toBeVisible();
  expect(screen.getByText(/1 attempt left out because they were measured/)).toBeInTheDocument();
  expect(screen.getAllByRole("row", { hidden: true })).toHaveLength(3);
});

test("attempts that are too short are not called nothing", async () => {
  open([item(1, [[60, 2]])]);
  expect(await screen.findByText(/fewer than 3 pliés, which is too few to compare/)).toBeVisible();
  expect(screen.queryByText(/nothing measured yet/)).not.toBeInTheDocument();
  expect(screen.getByText("1 measured attempt on 1 day.")).toBeVisible();
});

test("a full list says that it is only the latest", async () => {
  open(Array.from({ length: 100 }, () => item(1, uneven)));
  expect(await screen.findByText(/Your latest 100 measured attempts/)).toBeVisible();
});

test("an empty history starts from the dancer's goal, and says when saving is off", async () => {
  open([], { goals: ["Steady tempo"], keep_derived_data: false });
  expect(await screen.findByRole("heading", { name: "Where to start" })).toBeVisible();
  expect(screen.getByText(/your own goals: a steady tempo/)).toBeVisible();
  expect(screen.getByText(/Saving measurements is off/)).toBeVisible();
});
