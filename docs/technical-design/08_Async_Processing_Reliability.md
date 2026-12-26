# 8. Async processing and reliability

**Status: proposed for v0.5.** There is no queue or worker. The browser does all the measuring today, so a queue would have nothing to do (ADR-28).

Video analysis takes longer than a web request should, so the API records the work and a worker does it. PostgreSQL holds the truth. Redis only carries messages.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant D as PostgreSQL
  participant R as Redis
  participant W as Worker
  C->>A: POST analysis run
  A->>D: Save run, job and outbox event (one transaction)
  A-->>C: 202 Accepted
  D->>R: Dispatcher publishes event
  R->>W: Deliver (possibly twice)
  W->>D: Claim lease, generation + 1
  W->>W: Analyse
  W->>D: Save result if generation still matches
  C->>A: GET result
```

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> PROCESSING
  PROCESSING --> SUCCEEDED
  PROCESSING --> RETRY_PENDING
  RETRY_PENDING --> PROCESSING
  PROCESSING --> FAILED
  QUEUED --> CANCELLED
  PROCESSING --> CANCEL_REQUESTED
  CANCEL_REQUESTED --> CANCELLED
```

| Problem | Mechanism |
|---|---|
| API crashes after saving, before publishing | **Outbox**: the message is saved in the same transaction and published later |
| Message delivered twice | **Idempotent claim**: only one worker takes the lease |
| Worker dies | **Lease** expires and the job is picked up again |
| Slow worker returns after losing its lease | **Fencing token**: its old generation number is rejected |
| Client retries a request | **Idempotency key** returns the first run |

Delivery is at least once. The goal is that repeating work is harmless, not that it never repeats.

## Acceptance

Each failure listed in section 14 of the specification has a test that causes it.
