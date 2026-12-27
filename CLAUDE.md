# Ballet Lab 2.0

Evidence-based ballet practice app, owned by Emi Matsui, a computer science student building it partly to learn. Explain significant decisions and tradeoffs.

Read before changing behaviour: `docs/PROJECT_SPECIFICATION.md` (what to build) and the relevant file in `docs/technical-design/` (how, and what is actually implemented).

## Constraints

- Modular monolith. The motion, feedback and personalization engines must not import FastAPI, the database or front-end code.
- Missing landmarks are invalid, never zero. Poor data produces no correction.
- A difference from a reference is not automatically a mistake. No diagnosis, no unsupported ballet claims.
- `/api/v1/capabilities` and technique `status` must tell the truth. Set them only when the feature works.
- Add tables, services and folders only when a feature uses them.
- No paid services. The app must work without an LLM. Gemini is optional, gets only findings from the fixed list in `schemas/coach.py`, never video or body positions, and only after the dancer agrees.
- `legacy/` is reference only. Do not import it.
- The v1 videos are not licensed for publication. They may be viewed locally in `local-reference/` (ignored by Git). Never commit, upload, deploy or show them, or images made from them.
- `accuracy-data/` holds private videos of real people (ignored by Git). Never commit, upload or show its contents, and make no accuracy claim without a report from it. `make drawings` measures drawings, not dancers.
- Do not deploy with Render. Railway is planned for v1.0.
- The interface is in English.

## Conventions

- Backend: Python 3.12, uv, strict mypy, Ruff, synchronous SQLAlchemy. Raise `ApiError` for expected failures.
- Front end: strict TypeScript. API types are generated; never edit `src/types/api.ts`.
- Private data: take the user from `CurrentUser` and put the owner in the query. Someone else's resource is a 404. Add new endpoints with IDs to `tests/integration/test_ownership.py`.
- Movement calculations live in `frontend/src/features/motion` (no React), the components that show them in `features/results`, and what several pages use in `src/shared`. After changing a rule, run `make drawings` before and after, and raise the version with a migration.
- Coaching rules live in `frontend/src/features/coach` as plain functions. Compare a dancer only with themselves or a chosen reference, never with an ideal.
- Saved measurements need `keep_derived_data`. Never send body positions.
- Camera: release the stream, recorder, timers and object URLs on every way out of the page. Never send video to the server without the dancer's choice (`keep_raw_video`), and check it in the API too.
- Videos: create the row before the file, and delete the file before the row. Generate test videos; never commit one.
- Schema change: new Alembic migration, with a working downgrade.
- API change: run `make contract`. Design change: edit the numbered file, run `make docs`.

## Checks

`make up`, then `make -j3 check` and `make e2e`. Integration tests need PostgreSQL. Report only results that were actually run.

Do not push, deploy, delete existing work or spend money without permission.
