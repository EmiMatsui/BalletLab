# Ballet Lab 2.0: technical design

This design turns the [project specification](../PROJECT_SPECIFICATION.md) into decisions. If they disagree, the specification wins on *what* to build and this design records *how*.

The numbered files are where edits are made. `Integrated_Technical_Design.md` is the canonical full document, built from them with `make docs`. CI fails if the two differ, so they cannot drift apart.

## Status labels

| Label | Meaning |
|---|---|
| **Confirmed** | Required by the specification |
| **Proposed** | A design choice that can still change |
| **Open** | Needs an answer; listed in document 14 |
| **Implemented** | In the code and covered by a test that has been run |
| **Measured** | A number from a recorded run |

## Where the project is

v0.1 Foundation is **implemented**. In v0.2, the API for accounts, profiles, sessions and attempts the camera practice screen and video upload are **implemented**. Real sign-in and screens for past sessions and settings are not. Everything about poses, feedback, jobs and coaching is **proposed** and not built.

There are no **measured** performance results yet.

## Documents

1. Product requirements and UX
2. System architecture
3. Motion analysis and recognition
4. Feedback engine
5. Personalization engine
6. Data architecture
7. API contracts
8. Async processing and reliability
9. Security and privacy
10. Nonfunctional requirements and observability
11. Testing and evaluation
12. Infrastructure and DevOps
13. Roadmap
14. Decisions, open questions and references
