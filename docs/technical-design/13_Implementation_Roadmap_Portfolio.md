# 13. Roadmap

| Milestone | Outcome | Status |
|---|---|---|
| v0.1 | Tested foundation from database to browser | Implemented locally; CI not yet run on GitHub |
| v0.2 | Sign in, record or upload an attempt, choose retention | Next |
| v0.3 | Plié phases and measurements | Proposed |
| v0.4 | Evidence-based feedback, live and after practice | Proposed |
| v0.5 | Reliable server analysis | Proposed |
| v0.6 | References, DTW, performance review | Proposed |
| v0.7 | Progress over compatible sessions | Proposed |
| v0.8 | Personal recommendations | Proposed |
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

1. `users` table and token checking, tested with locally signed keys.
2. Sessions and attempts, with two-user ownership tests on every endpoint.
3. Retention choices, with no raw video by default.
4. Camera preview and recording, including denied permission.
5. Upload with limits, through a local storage adapter.

## Portfolio evidence

Evidence is linked from where it lives: the audit, these diagrams, the decision records in document 14, and the tests. Benchmarks and fault-injection reports are added when they have been run.
