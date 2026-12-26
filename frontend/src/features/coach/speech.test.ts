import { afterEach, expect, test, vi } from "vitest";
import { say } from "./speech";

afterEach(() => {
  Reflect.deleteProperty(window, "speechSynthesis");
});

test("only a voice on this device is used, and a late cue is dropped", () => {
  const voices = [{ lang: "en-US", localService: false }, { lang: "ja-JP", localService: true }];
  const synthesis = { getVoices: () => voices, speak: vi.fn(), cancel: vi.fn() };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synthesis });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(readonly text: string) {} });
  expect(say("One")).toBe(false);
  expect(synthesis.speak).not.toHaveBeenCalled();
  voices.push({ lang: "en-GB", localService: true });
  expect(say("Two")).toBe(true);
  expect(synthesis.cancel).toHaveBeenCalled();
  expect(synthesis.speak.mock.calls[0]?.[0]).toMatchObject({ text: "Two", voice: voices[2] });
});

test("a browser without speech stays silent", () => {
  expect(say("One")).toBe(false);
});
