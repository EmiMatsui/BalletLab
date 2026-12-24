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

## Open questions

| # | Question | Needed by |
|---|---|---|
| 1 | Who owns the v1 videos, and may they stay public? | Now |
| 2 | Is a Render service still deploying from `main`? | Before merging |
| 3 | Supabase Auth, or another provider? | v0.2 |
| 4 | English, Japanese or both? v1 was Japanese; v2 is currently English. | v0.2 |
| 5 | Which test device defines "15 FPS"? | v0.3 |
| 6 | Who can review feedback rules as a qualified teacher? | v0.4 |

## References

- Sakoe and Chiba (1978), *Dynamic programming algorithm optimization for spoken word recognition*: the DTW band.
- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)
- [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
