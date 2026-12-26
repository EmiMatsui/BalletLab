# 7. API contracts

The exact contract is `shared/contracts/openapi.json`, generated from the code. TypeScript types are generated from that file. If a Python response changes and the front end does not, a test or the compiler fails.

## Implemented

| Request | Success | Failure |
|---|---|---|
| `GET /healthz` | 200: the process is running | |
| `GET /readyz` | 200: database reachable, migrations applied | 503 |
| `GET /api/v1/capabilities` | 200 | |
| `GET /api/v1/techniques` | 200 | 503 |
| `GET /api/v1/techniques/{id}` | 200 | 404, 422, 503 |

These need a sign-in token, and can also return 401 and 503:

| Request | Success | Other failures |
|---|---|---|
| `GET /api/v1/users/me` | 200; creates the account on first use | |
| `DELETE /api/v1/users/me` | 204; deletes the account and everything in it | |
| `GET`, `PATCH /api/v1/users/me/profile` | 200 | 422 |
| `GET /api/v1/sessions` | 200, newest first, by cursor | 422 |
| `POST /api/v1/sessions` | 201; accepts an `Idempotency-Key` | 422 |
| `GET /api/v1/sessions/{id}` | 200 | 404 |
| `PATCH /api/v1/sessions/{id}` | 200; completes or cancels | 404, 409 |
| `DELETE /api/v1/sessions/{id}` | 204 | 404 |
| `GET /api/v1/sessions/{id}/attempts` | 200 | 404 |
| `POST /api/v1/sessions/{id}/attempts` | 201 | 404, 409 |
| `PATCH /api/v1/attempts/{id}` | 200; completes or discards | 404, 409 |

| `GET /api/v1/attempts/{id}/assets` | 200 | 404 |
| `POST /api/v1/attempts/{id}/assets` | 201; reserves space for a video | 403, 404, 409, 413 |
| `PUT /api/v1/assets/{id}/content` | 200; receives and checks the video | 403, 404, 408, 409, 422 |
| `GET /api/v1/assets/{id}/content` | 200, or 206 for part of it | 404 |
| `DELETE /api/v1/assets/{id}` | 204 | 404 |
| `POST /api/v1/attempts/{id}/analysis-runs` | 201; saves what the browser measured | 403, 404, 409, 422 |
| `DELETE /api/v1/analysis-runs/{id}` | 204 | 404 |
| `DELETE /api/v1/analysis-runs` | 204; deletes all of the user's measurements | |
| `GET /api/v1/progress` | 200; the newest 100 results | |
| `POST /api/v1/coach/explanations` | 200; asks Gemini, saves nothing | 422, 429, 502 |

Someone else's resource returns the same 404 as one that does not exist. Repeating a change that has already happened returns 200. Unknown request fields are refused. The session list includes the number of attempts and kept videos, and the attempt list includes each kept video, so a page needs no request per item.

The rest of the catalog in section 13 of the specification is **proposed** and arrives with its milestone.

After an account is deleted, tokens issued before that moment get 401 `ACCOUNT_DELETED`. Repeating the deletion returns 204.

## Repeating a request safely

If the connection drops, the client cannot tell whether the session was created. It chooses a UUID before the first try and sends it as `Idempotency-Key` each time:

| Request | Answer |
|---|---|
| New key | 201, a new session |
| Same key, same body | 201, the first session as it is now |
| Same key, different body | 422 `IDEMPOTENCY_KEY_REUSED` |
| No key | 201, always a new session |

Keys belong to one user. Deleting a session also forgets its key.

Starting an attempt needs no key, because a session allows only one attempt at a time. A repeat returns 409 `ATTEMPT_IN_PROGRESS`. The practice page then discards the attempt it never heard about and tries once more. It does the same when finishing.

Saving a result needs no key either, because an attempt has one result. The same result again returns the first. A different one returns 409 `RESULT_EXISTS`.

## Errors

```json
{
  "error": { "code": "TECHNIQUE_NOT_FOUND", "message": "No technique has this ID.", "retryable": false },
  "request_id": "9f1c..."
}
```

Clients branch on `code`, never on `message`. `retryable` tells the interface whether to offer "Try again". The request ID is also in the `X-Request-ID` header and in the logs. Validation errors name the field but do not repeat the submitted value.

## Proposed conventions

- Creating server analysis returns 202. Creating a run that waits for a browser result returns 201.
- Creating a server analysis also accepts an `Idempotency-Key`.
- Lists that can grow use cursor pagination. The technique catalog is small and is returned whole.
