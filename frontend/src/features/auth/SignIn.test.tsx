import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { SignIn } from "./SignIn";

beforeEach(() => sessionStorage.clear());

const open = () =>
  render(
    <SignIn>{(_api, signOut) => <button onClick={() => signOut("Expired.")}>Inside</button>}</SignIn>,
  );
const enter = (token: string) => {
  fireEvent.change(screen.getByLabelText("Local test token"), { target: { value: token } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

test("a refused token shows why and is not stored", async () => {
  const body = {
    error: { code: "INVALID_TOKEN", message: "The sign-in token is not valid.", retryable: false },
    request_id: "trace-1234",
  };
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(body, { status: 401 }))));
  open();
  enter("bad");
  expect(await screen.findByRole("alert")).toHaveTextContent("not valid");
  expect(sessionStorage).toHaveLength(0);
});

test("a valid token opens the page, and signing out forgets it", async () => {
  const fetchMock = vi.fn(() => Promise.resolve(Response.json({ id: "1" })));
  vi.stubGlobal("fetch", fetchMock);
  open();
  enter(" good ");
  fireEvent.click(await screen.findByRole("button", { name: "Inside" }));
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/v1/users/me",
    expect.objectContaining({ headers: { Authorization: "Bearer good" } }),
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Expired.");
  expect(sessionStorage).toHaveLength(0);
});
