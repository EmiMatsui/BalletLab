# Ballet Lab

A web app that helps dancers practise, see what happened in their movement, and choose what to work on next.

**Status: a working plié coach for local use. v0.2, v0.3 and v0.6 are in progress.** The API supports accounts, profiles, practice sessions and attempts. You can record a plié or choose a video, and watch it back. The video leaves your browser only if you choose to keep it, and you can find and delete it later under Past sessions. You can also delete your whole account under Settings. After recording, your browser can find your body positions, count your pliés and measure them, without sending the video anywhere. It then says what was steady, what varied and what to try next. A live coach can count your pliés aloud while you record. You can compare two videos, and, if you choose to save measurements, follow your progress and get a suggested focus. Only plié is supported. The measurements have not been checked on real dancers, and no teacher has reviewed the feedback. See the [roadmap](docs/technical-design/13_Implementation_Roadmap_Portfolio.md).

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```sh
docker compose up --build --wait web
```

Open <http://127.0.0.1:5173>. API documentation is at <http://127.0.0.1:8000/docs>.

Edits to `backend/app` and `frontend/src` reload automatically. Stop with `docker compose down`; the database is kept.

## Sign in locally

Real sign-in is not connected yet. Print a one-hour token for a made-up user (this needs uv), then paste it into the camera screen, or into **Authorize** at <http://127.0.0.1:8000/docs>:

```sh
make dev-token DEV_USER=alice
```

## Run the checks

You also need [uv](https://docs.astral.sh/uv/) and [Node.js 26](https://nodejs.org/).

```sh
cd frontend && npm ci && npx playwright install chromium && cd ..
make -j3 check   # lint, types, tests, build
make e2e         # browser test against the running app
```

## Check the measurements

`make accuracy` compares the app with pliés that you counted and measured by hand. [How to film and compare](docs/accuracy-check.md). It has not been done with real dancers yet.

## Where things are

| Path | Contents |
|---|---|
| `backend/` | FastAPI, database models, migrations, tests |
| `frontend/` | React app and browser tests |
| `shared/contracts/` | The API contract that both sides use |
| `docs/` | [Specification](docs/PROJECT_SPECIFICATION.md), [technical design](docs/technical-design/00_Index.md), [v1 audit](docs/audit/v1-repository-audit.md) |
| `legacy/` | The original proof of concept |
