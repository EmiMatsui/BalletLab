# 11. Testing and evaluation

| Layer | Tool | What it proves today |
|---|---|---|
| Unit | Pytest | Error format, request IDs, safe logs, honest capabilities, contract file is current |
| Integration | Pytest with PostgreSQL | Migrations go up and down and match the models, constraints reject bad rows, readiness detects a missing schema |
| Front end | Vitest | Loading, success, outage with retry, non-JSON errors |
| End to end | Playwright | The page shows data from PostgreSQL, at desktop and phone width |

## Choices

- **Real PostgreSQL, not SQLite.** The two differ in constraints, UUIDs and locking, so SQLite could pass while production fails.
- **A new database for each integration test.** Tests cannot affect each other or development data, and can run in parallel. It is slower than rolling back a transaction, but migration tests need it.
- **Missing test database is a failure, not a skip.** A skipped test looks like a pass.

## Evaluating movement analysis (proposed)

Software tests show that the calculation is right. They do not show that the feedback is good ballet advice. These are evaluated separately: pose quality, phases, repetition counts, alignment and feedback. Reports include how often the system declined to answer.

Real recordings need permission. Until then, only synthetic movement is used, and no accuracy claim is made.
