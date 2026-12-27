# 2. System architecture

**Confirmed:** a modular monolith, with analysis able to run on its own.

```mermaid
flowchart LR
  subgraph Browser
    UI[React app]
    PW[Pose finder]
    PC[Plié calculations]
    CO[Coaching rules]
  end
  UI -->|REST| API[FastAPI]
  UI --> PW --> PC --> CO
  API --> DB[(PostgreSQL)]
  API --> S[(Private storage)]
  API -.-> Q[Redis]:::later
  Q -.-> W[Celery worker]:::later
  W -.-> DB
  W -.-> M[Motion engine in Python]:::later
  classDef later stroke-dasharray: 5 5
```

Solid parts are **implemented**. Dashed parts are **proposed**. The Python motion engine exists and is tested, but the running app does not use it: it is the reference that the browser's copy must agree with (ADR-24).

## Why a monolith

One deployable backend keeps transactions simple, costs one server, and suits one developer. Microservices would add network failures and deployments without solving a problem this project has. Heavy video work is the one part with a different load profile, so it moves to a worker process in v0.5 while sharing the same code.

## Boundaries

| Module | May depend on | Must not depend on |
|---|---|---|
| `motion_engine` (started in v0.3) | Standard library; NumPy if v0.6 needs it | FastAPI, the database, the front end |
| `features/motion`: the browser's calculations | MediaPipe, in `poses.ts` only | React, the server, other features |
| `features/coach`: `feedback.ts`, `cues.ts`, `recommend.ts` | Measured pliés and saved results | React, the network, storage (ADR-26) |
| `app` | All of the above | |

The engines take data and return data. That is what makes them testable with synthetic input and usable in more than one place.

## Request path today

Request → request ID and logging middleware → route → database session → typed response. Every failure leaves in one error format (document 7).

## Execution profiles

`BALLET_PROFILE` is `full_local` or `public_demo`. `GET /api/v1/capabilities` tells the front end what the running deployment can do. A flag becomes true only when the feature works, so the interface never offers work that nothing will process.
