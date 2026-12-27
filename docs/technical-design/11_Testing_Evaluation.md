# 11. Testing and evaluation

| Layer | Tool | What it proves today |
|---|---|---|
| Unit | Pytest | Token checks and forgeries, error format, request IDs, safe logs, honest capabilities, contract file is current. Plié phases, counts and depth on synthetic movement, and refusing to measure when the dancer is missing, sitting, cut off or moving one leg |
| Integration | Pytest with PostgreSQL | Keeping and deleting videos, consent withdrawn or session deleted during an upload, limits. Ownership between two users, session and attempt rules, simultaneous and repeated requests, paging. Migrations go up and down and match the models, constraints reject bad rows. Results need permission, repeat safely, never change, and are erased even while one is being saved. Readiness detects a missing schema |
| Front end | Vitest | Camera problems, countdown, time limit, leaving at awkward moments, failed saves, sign-in. History, deleting with confirmation, settings. Drawing body positions, hidden points, cancelling. The browser's plié calculations give Python's answers for 12 shared movements. Feedback, live cues, advice and alignment on made-up pliés, including the cases where nothing may be said. The live coach on a slow or failing device. Saving waits for permission and for the attempt to end. Loading, success, outage with retry, non-JSON errors |
| End to end | Playwright | The page shows data from PostgreSQL. A generated camera picture is recorded and played back, and no video is uploaded. Blocked access is explained. A generated clip is sent only after opting in, and comes back identical. An answer lost on the way back does not create a second session or block the practice. Body positions are found in a drawn figure whose knees are bent 60 degrees, nobody is found in an empty picture, and no other server is contacted. Two drawn pliés of different depth and speed are counted and measured. Results are saved only after opting in, appear as progress and can be erased. The live coach counts a drawn dancer in front of a pretend camera. Two videos are compared without sending anything. A drawn sequence of five movements and one unknown one is divided into the right parts, and nothing is sent to Gemini before agreeing. Tendus with a bent knee are measured. At desktop and phone width, in Chrome only |

## Choices

- **Real PostgreSQL, not SQLite.** The two differ in constraints, UUIDs and locking, so SQLite could pass while production fails.
- **A new database for each integration test**, copied from one migrated template. Tests cannot affect each other or development data. Rolling back a transaction would be faster, but could not test simultaneous requests.
- **Missing test database is a failure, not a skip.** A skipped test looks like a pass.

- **Races are staged, not hoped for.** An early test sent simultaneous requests and passed even with the lock removed. The current tests hold a database lock until the competing requests are waiting.

- **No real recordings.** Every test video is generated while the tests run. The test dancer is a drawing.

- **Test clips are checked before use.** On 2026-12-25, a browser test counted 2 of 4 pliés on a heavily loaded computer. The filmed clip itself had holes of up to 0.7 seconds, and the app does not count across holes. The page now says when this happens. The tests film again if a clip has a hole, but never retry the app's answer.

**Unexplained:** on 2026-12-23 a valid clip was refused once while the computer was heavily loaded. It did not happen again in 48 direct checks and 96 further tests. The code then reported every checker failure as a damaged video. It now separates the two and logs the reason.

## Deliberate breaks

On 2026-12-23, six protections were removed one at a time in a scratch copy: the three ownership filters, the session lock, the audience check and the first-login conflict handling. The tests failed each time. The same was done for repeated session requests: looking before inserting, ignoring the key, and accepting a changed request each made a test fail. For the plié calculations, 13 parts were changed or removed one at a time. Three were missed at first, so tests were added until each one was caught.

On 2026-12-25, 13 parts of deleting an account were changed or removed one at a time. Two were missed at first: locking the user, without which a video kept in a brand-new session could be left behind, and deleting the same account twice. Both now have a test.

On 2026-12-26, 33 parts of the new movements, Performance Review and the Gemini connection were changed or removed one at a time. Two were missed at first. One was a check that other rules already covered, and it was removed. The other was comparing knees with the dancer's own standing position, which now has a test.

Later that day, 14 parts of the new measuring rules were changed or removed. Four were missed at first, because another rule refused the same example. Each now has an example that only it refuses.

## Evaluating movement analysis (proposed)

`make drawings` takes about 80 seconds and shows whether a change to the rules or the model helped, on a drawn 3D dancer seen from nine sides. It fails if the results get clearly worse. It is not part of `make check`, and it cannot replace real dancers. If you adjust a setting to these pictures, check it on other camera positions too.

Software tests show that the calculation is right. They do not show that the feedback is good ballet advice. These are evaluated separately: pose quality, phases, repetition counts, alignment and feedback. Reports include how often the system declined to answer.

**Ready to use, but not yet used with real dancers:** [`make accuracy`](../accuracy-check.md) compares the app with counts, times and knee bends written down by hand. It measures the videos in Chrome with the app's own code and reports missed and invented pliés, differences in depth and time, and refused videos.

- **Hand counts come first.** The command stops if a video has no count, and shows the app's answers only in the report. Seeing them earlier would influence the count.
- **Pliés are matched by time.** Comparing totals would let a missed plié and an invented one cancel out.
- **No pass mark.** A handful of videos cannot support one, so the report gives numbers with the count of videos and dancers behind them.
- **The videos stay private**, in a folder that Git ignores. The page that measures them can contact only the local app.

It covers finished videos, not the live coach. Real recordings need permission. Until some have been checked, no accuracy claim is made.
