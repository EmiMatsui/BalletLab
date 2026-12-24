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

The rest of the catalog in section 13 of the specification is **proposed** and arrives with its milestone.

## Errors

```json
{
  "error": { "code": "TECHNIQUE_NOT_FOUND", "message": "No technique has this ID.", "retryable": false },
  "request_id": "9f1c..."
}
```

Clients branch on `code`, never on `message`. `retryable` tells the interface whether to offer "Try again". The request ID is also in the `X-Request-ID` header and in the logs. Validation errors name the field but do not repeat the submitted value.

## Proposed conventions

- Private resources belonging to someone else return 404, so their existence is not revealed.
- Creating server analysis returns 202. Creating a run that waits for a browser result returns 201.
- Creation requests accept an `Idempotency-Key`, so a retry does not create a duplicate.
- Lists that can grow use cursor pagination. The technique catalog is small and is returned whole.
