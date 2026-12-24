import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { HomePage } from "./HomePage";

const healthy: Record<string, unknown> = {
  "/readyz": { status: "ok" },
  "/api/v1/capabilities": {
    profile: "full_local",
    analysis: { browser: false, server: false },
    practice_modes: [
      { id: "technique_lab", name: "Technique Lab", available: false },
      { id: "progress_review", name: "Progress Review", available: true },
    ],
  },
  "/api/v1/techniques": {
    items: [{ id: "1", slug: "plie", name: "Plié", config_version: null, status: "planned" }],
  },
};

const respondHealthy = (path: string) => Promise.resolve(Response.json(healthy[path]));

test("shows modes and techniques, and labels what is not built", async () => {
  vi.stubGlobal("fetch", vi.fn(respondHealthy));
  render(<HomePage />);
  expect(screen.getByRole("status")).toHaveTextContent("Connecting");
  expect(await screen.findByText("Plié")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Technique Lab" }).closest("li")).toHaveTextContent(
    "Not built yet",
  );
  expect(screen.getByRole("heading", { name: "Progress Review" }).closest("li")).toHaveTextContent(
    "Available",
  );
});

test("explains an outage and recovers on retry", async () => {
  const outage = {
    error: { code: "DATABASE_UNAVAILABLE", message: "The database is unavailable.", retryable: true },
    request_id: "trace-1234",
  };
  const fetchMock = vi.fn<(path: string) => Promise<Response>>(() =>
    Promise.resolve(Response.json(outage, { status: 503 })),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<HomePage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("The database is unavailable.");
  expect(screen.getByRole("alert")).toHaveTextContent("trace-1234");

  fetchMock.mockImplementation(respondHealthy);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Plié")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test.each([
  ["network failure", () => Promise.reject(new TypeError("fetch failed")), "Could not reach"],
  [
    "non-JSON proxy error",
    () => Promise.resolve(new Response("Bad Gateway", { status: 502 })),
    "unexpected response",
  ],
])("handles a %s", async (_name, respond, message) => {
  vi.stubGlobal("fetch", vi.fn(respond));
  render(<HomePage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
});
