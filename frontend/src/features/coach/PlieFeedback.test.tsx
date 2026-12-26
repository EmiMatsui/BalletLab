import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Plie } from "./feedback";
import { PlieFeedback } from "./PlieFeedback";

const plies = (...depths: number[]): Plie[] =>
  depths.map((maxBendDeg, i) => ({
    startMs: i * 3000,
    bottomStartMs: i * 3000 + 1000,
    bottomEndMs: i * 3000 + 1200,
    endMs: i * 3000 + 2200,
    maxBendDeg,
  }));

test("a difference comes with its evidence, one suggestion and its limits", () => {
  const onSeek = vi.fn();
  render(<PlieFeedback heading="h3" plies={plies(60, 85, 60)} goal={null} onSeek={onSeek} />);
  expect(screen.getByText(/bent about 25° more than your shallowest/)).toBeVisible();
  expect(screen.getByText(/Try next: the same depth every time/)).toBeVisible();
  expect(screen.getByText(/ask a teacher/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^Watch plié 2:/ }));
  expect(onSeek).toHaveBeenCalledWith(3000);
});

test("a goal that cannot be measured is admitted", () => {
  const page = render(<PlieFeedback heading="h3" plies={plies(60, 60, 60)} goal="Heels down" />);
  expect(screen.getByText(/“Heels down”. That cannot be measured yet/)).toBeVisible();
  page.rerender(<PlieFeedback heading="h3" plies={plies(60, 60, 60)} goal="Same depth" />);
  expect(screen.queryByText(/cannot be measured/)).not.toBeInTheDocument();
});

test("nothing is said about an earlier attempt that is too short to compare", () => {
  for (const previous of [[], plies(60, 90)]) {
    const page = render(
      <PlieFeedback heading="h3" plies={plies(60, 60, 60)} goal={null} previous={previous} />,
    );
    expect(screen.queryByText(/Compared with/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No clear difference/)).not.toBeInTheDocument();
    page.unmount();
  }
});

test("buttons for the same plié have different names", () => {
  const uneven = plies(60, 90, 60);
  uneven[1] = { ...uneven[1], endMs: (uneven[1]?.startMs ?? 0) + 6000 } as Plie;
  render(<PlieFeedback heading="h3" plies={uneven} goal={null} onSeek={vi.fn()} />);
  const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
  expect(names.filter((name) => name?.startsWith("Watch plié 2")).length).toBeGreaterThan(1);
  expect(new Set(names).size).toBe(names.length);
});

test("two pliés are not enough, and an earlier attempt is compared", () => {
  const page = render(<PlieFeedback heading="h3" plies={plies(60, 90)} goal={null} />);
  expect(screen.getByText(/at least 3 pliés/)).toBeVisible();
  page.rerender(
    <PlieFeedback heading="h3" plies={plies(60, 60, 60)} goal={null} previous={plies(60, 90, 60)} />,
  );
  expect(screen.getByText(/depth by less than 5°. Last time it was about 30°/)).toBeVisible();
});
