# 14. Decisions, open questions and references

## Decisions

**ADR-1: Keep v1 in `legacy/v1` on the same history.** A new repository would lose the story of the project; editing v1 in place would mix two designs. Cost: the repository stays large because of the videos.

**ADR-2: Synchronous SQLAlchemy.** FastAPI runs ordinary functions in a thread pool, so a waiting query does not block other requests. Celery workers are synchronous too, so the same database code will serve both. Async would handle more simultaneous waiting requests, which this project does not need. Cost: concurrency is limited by the thread pool and connection pool.

**ADR-3: Readiness checks the migration version.** The API reports not ready if its schema is missing or different. This catches a forgotten migration at once. Cost: an old API version becomes not ready as soon as a newer migration is applied, so rolling deployment will need this revisited before v1.0.

**ADR-4: Generate TypeScript types from OpenAPI.** Hand-written types drift. Cost: one generation step, `make contract`.

**ADR-5: Development proxy instead of CORS.** The browser sees one origin, so no cross-origin permission is needed. If v1.0 hosts the front end separately, an exact allowed origin will be added.

**ADR-6: Add infrastructure when it has work to do.** Redis and Celery arrive in v0.5, and tables arrive with their features. Cost: Compose grows over time.

**ADR-7: The integrated design is generated.** The specification asks for both topic files and one canonical document. Generating one from the other keeps them identical.

**ADR-8: TypeScript 5.9.** TypeScript 7 exists, but the current `typescript-eslint` and `openapi-typescript` do not support it.

**ADR-9: Create the account on the first signed-in request.** No sign-up webhook is needed, and the unique constraint settles simultaneous first requests. Cost: each request looks up the user.

**ADR-10: Lock the session row for changes.** Attempt numbers and state checks stay correct when requests overlap. Cost: changes to one session run one at a time, which is how a dancer uses it anyway. The partial unique index is a second safeguard.

**ADR-11: Cursor paging by creation time and ID.** Page numbers would repeat or skip items when a session is added. Cost: no jumping to page 7.

**ADR-12: English interface, no Render, no v1 videos.** Decided by the project owner on 2026-12-23. v1 was Japanese, deployed with Render, and included videos that the project may not publish.

**ADR-13: Recordings stay in browser memory.** The dancer can review and retry without giving up the video, and no storage is needed. Cost: a reload loses it, and memory limits recording to 60 seconds.

**ADR-14: Hash links instead of a routing library.** The app has seven pages. One takes an ID and one an optional suggestion. One small function still covers that. A router will be worth adding when pages nest.

**ADR-15: Uploads go through the API to local disk.** It is simple, free and private. The specification also lists `/assets/{id}/complete` and `/download-url`, which suit a storage service that browsers talk to directly. They will be added if v1.0 uses one. Cost: the API carries the video traffic.

**ADR-16: PyAV checks videos in a separate process.** Only decoding shows that a file is a real video, and parsers have security bugs, so they are kept apart from the server. Cost: a larger image, and a short wait after each upload.

**ADR-17: Kept videos are fetched, then played.** A video element cannot send the sign-in token, and a token in the address would end up in logs and history. Cost: the whole video loads before it plays, up to 200 MB. Short-lived signed links would solve this if storage moves to a cloud service.

**ADR-18: The idempotency key is a column on the session.** The specification lists an `idempotency_keys` table. That suits stored responses shared by many endpoints, but it needs expiry and cleanup. With one endpoint, a unique column does the job: the key and the session are saved together or not at all. Cost: each further endpoint needs its own column, and if the dancer changes the goal after a lost answer, the first, empty session remains.

**ADR-19: The practice page clears a left-over attempt instead of sending a key.** A key helps only when the same request is repeated. Reacting to `ATTEMPT_IN_PROGRESS` also covers a lost discard, a switch from camera to file, and finishing without another try. It needs no database change. It is safe because each practice page has its own session, and an attempt whose start was never confirmed has no recording. Cost: up to three more requests after a failure, and a discarded attempt in the history.

**ADR-20: The plié calculations use plain Python, not NumPy.** They work on six points per frame, so there is nothing for NumPy to speed up. Plain arithmetic is also easy to repeat in TypeScript if the browser needs it. Cost: DTW in v0.6 may still need NumPy.

**ADR-21: Body positions are found in the browser, from the finished video.** The video never has to leave the device, and the server needs no video processing. Checking a finished video allows the more accurate full model, because it does not have to keep up with live movement. Cost: about 20 MB to load the first time, and roughly the length of the video to wait.

**ADR-22: MediaPipe stays at 0.10.35 and is served by the app.** Later versions report usage to Google. The model is downloaded when the app is built and checked against a known SHA-256. Cost: no library updates until this is reviewed again, including security fixes. The library reads only the dancer's own video.

**ADR-23: Play the video instead of jumping to each frame.** Jumping took 56 to 130 ms per frame and finding a body 25 to 36 ms. For an 11-second video, playing cut the time from 33 to about 13 seconds. Cost: the checked frames differ slightly between runs.

**ADR-24: The plié calculations exist twice.** Running them on the server would mean sending body positions, which are private. The Python version stays because server analysis (v0.5) needs it. Cost: every change is made twice. The shared movements make a difference between the copies fail a test. Compiling one version to run in both places was considered, but it adds a build step for about 250 lines of arithmetic.

**ADR-25: Save the pliés, not the body positions.** A result is four times and one angle per plié. That is enough for feedback and progress, and says much less about a person than their movements do. Cost: a better calculation cannot be applied to old attempts.

**ADR-26: Feedback and advice run in the browser, from one set of rules.** They must also work when nothing is saved, so the rules have to exist there. Repeating them in Python would create two copies to keep equal. This differs from the specification, which puts these engines in the backend. They are plain functions without page or network code. Cost: server analysis, if it comes, would need to share or move them.

**ADR-27: The live coach repeats the finished-recording calculation.** A separate live version could disagree with it. A recording is at most 60 seconds, so repeating the work four times a second is affordable. Cost: the work grows with the length of the recording.

**ADR-28: No Redis or Celery yet.** The browser measures everything, so a queue would carry no work. It becomes useful if videos are analysed on the server. Cost: the reliability work planned for v0.5 is not done.

**ADR-29: One request saves a browser result.** The specification creates an empty run first and then fills it in. That suits work that takes time. The browser already has the result, so two steps would only add a state in which the result is missing. Cost: server analysis will need its own request.

**ADR-30: Remember a deleted account briefly, as a hash.** Accounts are created on the first signed-in request (ADR-9), and a token stays valid until it expires. A page left open in another tab would therefore create the account again, seconds after the dancer was told that it is gone. The app compares the token's time of issue with the time of deletion. It looks only when no account is found, so normal requests are not slower. Tokens hold whole seconds, so one issued in the same second as the deletion is refused too, and signing in once more works. Cost: a trace of the deletion remains for at least 8 days. Someone who knows an identity could check whether it was deleted.

**ADR-31: Without a real graphics chip, use the processor.** Browsers imitate a missing chip in software, and the model then runs, but slowly. In a Linux container with 4 processors, checking a 4-second video took 58 seconds with the imitation and 7 without. The app recognizes the common imitations by name, because Chrome does not refuse them when asked to. Cost: a new imitation has to be added to the list, and until then the analysis is slow there, but not wrong.

**ADR-32: New movements share one calculation, in the browser only.** Each is an entry with a number to follow and a test that tells it apart. A separate pipeline per movement would repeat the same work, and a YAML file could not express those tests. Unlike plié (ADR-24), there is no Python copy, because nothing on the server would use it. Cost: server analysis would have to add one.

**ADR-33: Two matches mean "not recognized".** The rules give no reliable measure of how sure they are, so choosing the better match would only look certain. The dancer sees both names and decides. Cost: more parts without a name.

**ADR-34: Gemini explains, and never measures.** It receives finished findings, not video or body positions, and its answer is checked before it is shown. Letting it watch the video could cover more steps, but would send private video to Google and give judgements that cannot be checked. Cost: it can say little that the app does not say already.

**ADR-35: Performance Review saves nothing.** The table for results fits only pliés, and a general one should wait until the measurements have been checked on real dancers. Cost: a review is gone when the page is closed.

**ADR-36: Depth and lift come from lengths, not from angles in the picture.** An angle in a flat picture depends on where the camera stands. How far the hip is above the ankle does not, so together with the length of the dancer's own leg it gives the real angle. MediaPipe's own 3D positions were tried first, and were about 15° off for the knee where the picture was about 2° off. Results from the old rules cannot be compared with new ones, so the calculation version went from 1 to 2. Cost: the camera must be level and still, and progress starts a new group.

**ADR-37: The standard pose model stays.** Google reports better results for the heavier model on real dance pictures (97.2 against 96.3 PCK@0.2). On our drawings it found fewer movements, mainly because it is less sure of the leg behind. It is also 21 MB larger and slower. Real videos could change this decision.

## Open questions

| # | Question | Needed by |
|---|---|---|
| 1 | Has GitHub Support cleared the old commits that contained the v1 videos? | Now |
| 2 | Has any old Render service been switched off in the Render dashboard? | Before merging |
| 3 | Supabase Auth, or another provider? | v0.2 |
| 5 | Which test device defines "15 FPS"? | v0.3 |
| 7 | Does the public demo need accounts, or can it run without storing anything? | v1.0 |
| 8 | Is the v0.5 reliability work postponed or dropped? | v0.5 |
| 9 | How useful, and how often refused, are real answers from Gemini? | v0.6 |
| 6 | Who can review feedback rules as a qualified teacher? | v0.4 |

## References

- Sakoe and Chiba (1978), *Dynamic programming algorithm optimization for spoken word recognition*: the DTW band.
- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)
- [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
