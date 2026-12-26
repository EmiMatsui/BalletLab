# 12. Infrastructure and DevOps

## Local, implemented

```mermaid
flowchart LR
  db[(db)] -->|healthy| migrate -->|succeeded| api -->|ready| web
```

`make up` starts the services in this order. Migrations run in their own container, because several API copies starting together would otherwise race to migrate.

Kept videos live in the Docker volume `video-data`. `docker compose down` keeps them; `docker compose down -v` deletes them and the database.

To use Gemini, put `BALLET_GEMINI_API_KEY` in `.env` and run `make up`. Without it, everything else works.

Lockfiles (`uv.lock`, `package-lock.json`) fix dependency versions. The front-end image is for development only; a production image waits for the hosting decision.

## CI, written but not yet run on GitHub

Three parallel jobs: backend, frontend and end to end. They run on pull requests and on `main`. The same commands were run locally.

## Railway, proposed for v1.0

Render, which v1 used, is not a deployment target (**confirmed**), and its configuration has been removed.

Current quotas and prices have **not** been checked. That must happen before any deployment work. The public demo runs without Redis, workers or server video processing, and does pose estimation in the browser.

Steps to design then: migrate before release, use `/readyz` as the health check, run a smoke test, and write rollback instructions. Migrations need to work with the previous code version for a rollback to be safe.
