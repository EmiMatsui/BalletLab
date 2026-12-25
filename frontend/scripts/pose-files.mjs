// Puts the pose library's engine and model in public/pose, so the app serves
// them itself and a dancer's browser never contacts another company.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
const SHA256 = "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1";

const folder = new URL("../public/pose/", import.meta.url);
const engine = new URL("../node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url);
const model = new URL("pose_landmarker_full.task", folder);
const isRight = (data) => createHash("sha256").update(data).digest("hex") === SHA256;

await mkdir(folder, { recursive: true });
for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  await copyFile(new URL(name, engine), new URL(name, folder));
}
const existing = await readFile(model).catch(() => null);
if (!existing || !isRight(existing)) {
  const response = await fetch(MODEL);
  if (!response.ok) throw new Error(`The pose model could not be downloaded (${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!isRight(data)) throw new Error("The pose model is not the expected file.");
  await writeFile(model, data);
}
