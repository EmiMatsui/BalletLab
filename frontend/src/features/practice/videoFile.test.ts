import { expect, test } from "vitest";
import { openVideoFile, videoType } from "./videoFile";

const limits = { max_bytes: 10, max_seconds: 60 };

test("recorder types are reduced to the part that matters", () => {
  expect(videoType(new Blob([], { type: "video/mp4;codecs=avc1" }))).toBe("video/mp4");
  expect(videoType(new Blob([], { type: "text/html" }))).toBeUndefined();
});

test.each([
  ["image/png", "x", "Choose an MP4"],
  ["", "x", "Choose an MP4"],
  ["video/mp4", "", "empty"],
  ["video/mp4", "x".repeat(11), "too large"],
])("refuses type %j with content %j", async (type, content, message) => {
  await expect(openVideoFile(new File([content], "f", { type }), limits)).rejects.toThrow(message);
});
