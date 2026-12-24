# 10. Nonfunctional requirements and observability

These are **targets**. None has been measured.

| Target | Value |
|---|---|
| Lightweight API, warm, p95 | 300 ms or less |
| Camera to visible feedback, p95 | 200 ms or less |
| Pose processing on a named device | 15 FPS or more |
| Local load | 10, 25 and 50 virtual users |

A result is recorded only with hardware, software versions, workload, sample size, warm or cold state and limitations. Load tests never run against the public deployment.

## Implemented

One JSON log line per request, with time, request ID, method, path, status and duration. To follow one request, search the logs for the ID shown in the error message.

## Proposed

Queue wait and processing time (v0.5). Frames processed and dropped, and peak memory (v0.3). A metrics server is not planned until logs stop being enough.
