import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

beforeEach(() => {
  sessionStorage.setItem("ballet-lab-local-token", "token");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ items: [], next_cursor: null }))),
  );
});

function go(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

test("the menu shows where you are, and signing out hides private pages", async () => {
  render(<App />);
  go("#/sessions");
  expect(await screen.findByText("You have no sessions yet.")).toBeVisible();
  expect(screen.getByRole("link", { name: "Past sessions" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Past sessions" })).not.toBeInTheDocument();
  expect(sessionStorage).toHaveLength(0);
});

test("a malformed session address falls back to home", () => {
  render(<App />);
  go("#/sessions/../users");
  expect(screen.getByRole("heading", { level: 1, name: "Ballet Lab" })).toBeVisible();
});

test("the menu link to the page you are on does not start it again", async () => {
  const answer = { items: [], goals: [], video: { max_bytes: 1, max_seconds: 60 }, coach: { explanations: false } };
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(answer))));
  render(<App />);
  go("#/practice?focus=tempo");
  const goal = await screen.findByLabelText(/work on/);
  expect(goal).toHaveValue("Keep a steady tempo");
  fireEvent.change(goal, { target: { value: "My own words" } });
  go("#/practice");
  expect(screen.getByLabelText(/work on/)).toHaveValue("My own words");
  expect(screen.getByRole("link", { name: "Practice" })).toHaveAttribute("aria-current", "page");
});
