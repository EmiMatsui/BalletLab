import { expect, test } from "@playwright/test";
import { expectNoSideScroll, headersFor, screenshot, setKeepVideos, signIn } from "./support/app";
import { makeClip, sequence, twice } from "./support/clips";

test("a video with several movements is reviewed part by part", async ({ page }) => {
  test.setTimeout(200_000);
  const facts: string[] = [];
  // Neither Gemini nor its key is used in tests. Only this answer is made up.
  await page.route("**/api/v1/capabilities", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), coach: { explanations: true } } });
  });
  await page.route("**/api/v1/coach/explanations", async (route) => {
    facts.push(route.request().postData() ?? "");
    await route.fulfill({
      json: { summary: "A made-up answer.", plan: ["Try 3 more."], model: "fake", sent: ["A fact."] },
    });
  });
  await signIn(page);
  await page.getByRole("link", { name: "Review", exact: true }).click();
  const file = page.getByLabel("Choose a video", { exact: true });
  await expect(file).toBeEnabled();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  const { seconds, steps } = sequence([
    ...twice([60]),
    [0, { lift: 38 }], [0, { lift: 20 }], [0, { lift: 38 }],
    ...twice([0, { lift: 60, knee: 80 }]), // an attitude, which the app does not know
    ...twice([25, { lift: 75, knee: 0 }]),
    ...twice([0, { rise: 0.25 }]),
    ...twice([0, { knee: 120 }]),
  ]);
  await file.setInputFiles(await makeClip(page, seconds, steps));
  await page.getByRole("button", { name: "Review this video" }).click();
  await expect(page.getByRole("heading", { name: "What happened" })).toBeVisible({ timeout: 70_000 });
  const parts = page.getByRole("list", { name: "Parts of the video" }).getByRole("heading");
  await expect(parts).toHaveText([
    "Part 1: 2 pliés", "Part 2: 3 tendus", "Part 3: not recognized",
    "Part 4: 2 grands battements", "Part 5: 2 relevés", "Part 6: 2 retirés",
  ]);
  await expect(page.getByText(/highest tendu was about (15|20)° higher than your lowest/)).toBeVisible();
  await expect(page.getByText(/In 2 of 2 grands battements, your supporting knee bent about (20|25)° more/)).toBeVisible();
  await screenshot(page, "review");
  await expectNoSideScroll(page);

  await page.getByRole("button", { name: "Watch part 4" }).click();
  await expect
    .poll(() => page.getByLabel("Your video").evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(9);
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "Explain this with Gemini" }).click();
  await screenshot(page, "agree");
  await expect(page.getByRole("button", { name: "Send to Gemini" })).toBeDisabled();
  expect(sent).toEqual([]);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole("button", { name: "Send to Gemini" }).click();
  await expect(page.getByText("A made-up answer.")).toBeVisible();
  await screenshot(page, "gemini");
  expect(sent).toHaveLength(1);
  // The real server would accept exactly this. Without a key, it stops after checking it.
  await page.unroute("**/api/v1/coach/explanations");
  const real = await page.request.post("/api/v1/coach/explanations", {
    headers: headersFor(),
    data: JSON.parse(facts[0] ?? "{}") as object,
  });
  expect(real.status()).not.toBe(422);

  await page.getByLabel("Part 2 was").selectOption("Something else");
  await expect(page.getByRole("region", { name: "3 tendus found" })).toHaveCount(0);
});

test("tendus can be practised, with feedback but without saving", async ({ page }) => {
  test.setTimeout(120_000);
  await setKeepVideos(page, false);
  await signIn(page);
  await page.getByLabel("Which movement?").selectOption("Tendu");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice a tendu");
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  await screenshot(page, "tendu-setup");
  const { seconds, steps } = sequence([...twice([0, { lift: 25, knee: 30 }]), [0, { lift: 25, knee: 30 }]]);
  await file.setInputFiles(await makeClip(page, seconds, steps));
  await page.getByRole("button", { name: "Find my tendus" }).click();
  await expect(page.getByRole("heading", { name: "3 tendus found" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/In 3 of 3 tendus, the knee of your lifted leg bent about (20|25|30)° more/)).toBeVisible();
  await screenshot(page, "tendu");
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: "Finish practice" }).click();
  await page.getByRole("link", { name: "See past sessions" }).click();
  await expect(
    page.getByRole("list", { name: /Sessions/ }).getByRole("listitem").first(),
  ).toContainText("Tendu");
});
