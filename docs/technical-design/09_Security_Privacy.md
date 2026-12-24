# 9. Security and privacy

## Implemented in v0.1

- Settings come from environment variables and are checked at startup. `.env` is ignored by Git.
- Unexpected errors return a generic message. Details go only to the log.
- Logs contain a fixed list of fields. Bodies, headers and query strings are not logged.
- Caller-supplied request IDs are accepted only in a safe format.
- No cross-origin access is allowed. In development the browser reaches the API through Vite.
- Containers run as non-root users, and ports are open to this computer only.

**There is no authentication yet.** Nothing private is stored, and v0.1 must not be deployed as if it were protected.

## Proposed for v0.2

- Supabase Auth issues tokens. The API checks signature, issuer, audience, expiry and subject.
- The owner always comes from the token, never from the request body.
- Every query for a private resource includes the owner. Tests use two users for each endpoint.
- Uploads are limited in size, duration, type and decoding cost. Storage keys are generated, never taken from filenames.

## Retention

Raw video and derived data are separate choices. The default is not to keep raw video.

## Deletion

Mark as deleting → block new work and links → fence active jobs → remove files → invalidate aggregates → record completion. Provider backups may keep data for longer, and the interface must say so unless the provider's policy has been checked.

## Reference recordings

Only recordings with recorded permission may be used. The v1 videos have no recorded permission and must not be used as built-in references, fixtures or demo material until that is resolved.
