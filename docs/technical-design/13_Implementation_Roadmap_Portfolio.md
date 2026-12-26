# 13. Roadmap

| Milestone | Outcome | Status |
|---|---|---|
| v0.1 | Tested foundation from database to browser | Implemented locally; CI not yet run on GitHub |
| v0.2 | Sign in, record or upload an attempt, choose retention | In progress: Real sign-in remains |
| v0.3 | Plié phases and measurements | In progress: works and can be saved; not checked on real dancers |
| v0.4 | Evidence-based feedback, live and after practice | Works for five movements, live only for plié; not reviewed by a teacher. Delivery history not built |
| v0.5 | Reliable server analysis | Proposed |
| v0.6 | References, DTW, performance review | In progress: two videos can be compared, and a video with several movements reviewed. No reference library |
| v0.7 | Progress over compatible sessions | Works for plié |
| v0.8 | Personal recommendations | First version works; no feedback memory |
| v1.0 | Public release | Proposed |

## v0.1 tasks

| Task | Accepted when | Done |
|---|---|---|
| Preserve v1 | History intact, code in `legacy/v1` | Yes |
| Audit | Main defects reproduced, not only described | Yes |
| Backend skeleton | Typed settings, one error format, request IDs, JSON logs | Yes |
| Database | Migration goes up and down and matches the models | Yes |
| Health and readiness | Database outage gives 503 on `/readyz` and 200 on `/healthz` | Yes |
| Front end | Shows real API data, and a useful error when it is down | Yes |
| Compose | One command starts everything | Yes |
| Automated tests | All layers pass locally | Yes |
| GitHub Actions | Passes on GitHub | **No: needs a push** |

## v0.2 tasks

| Task | Done |
|---|---|
| Users and token checking, with locally signed keys | Yes |
| Profile, including retention choices that default to off | Yes |
| Sessions and attempts, with two-user tests on every endpoint | Yes, API only |
| Sign-in in the web page | Local test tokens only |
| Camera preview, recording and replay, including denied permission | Yes, for Plié. Tested in Chrome with a generated picture |
| Screens for past sessions and settings | Yes |
| Upload with limits, through a local storage adapter | Yes |
| Idempotency keys for creating sessions | Yes |
| Deleting an account and everything in it | Yes. Deleting it at the sign-in provider waits for the provider |

## v0.3 tasks

| Task | Done |
|---|---|
| Knee angle, plié phases and repetition count, on synthetic movement | Yes |
| Find body positions in a recording | Yes, in the browser. Tested with a drawn figure in Chrome, not with real dancers |
| Show results | Yes |
| Fixtures shared by Python and the browser | Yes |
| Store results, with permission | Yes |
| Technique registry file | Yes, as a list in code (ADR-32) |
| Check on real recordings made with permission | No. The [tool and guide](../accuracy-check.md) are ready; the recordings are not |

## Portfolio evidence

Evidence is linked from where it lives: the audit, these diagrams, the decision records in document 14, and the tests. Benchmarks and fault-injection reports are added when they have been run.
