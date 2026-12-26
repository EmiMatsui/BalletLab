# 9. Security and privacy

## Implemented

- Settings come from environment variables and are checked at startup. `.env` is ignored by Git.
- Unexpected errors return a generic message. Details go only to the log.
- Logs contain a fixed list of fields. Bodies, headers and query strings are not logged.
- Caller-supplied request IDs are accepted only in a safe format.
- No cross-origin access is allowed. In development the browser reaches the API through Vite.
- Containers run as non-root users, and ports are open to this computer only.

### Sign-in tokens

The identity provider signs a token with a private key. The API checks it with the matching public key, so it never handles passwords or holds a secret that could create tokens. It checks signature, algorithm, issuer, audience, expiry, issue time and subject.

- Only `ES256` and `RS256` are accepted. Allowing `HS256` would let an attacker use the public key as a shared secret.
- With no keys configured, private endpoints refuse everyone.
- `public_demo` refuses to start with local development keys or a non-HTTPS key address.

For local work, `make dev-token DEV_USER=alice` prints a one-hour token. Its private key stays in `backend/.dev-auth`, which Git ignores.

### Ownership

The owner comes from the token and is part of each database query, not a check afterwards. One test reads the API contract and fails if an endpoint is neither public by design nor protected. Another fails if an endpoint with an ID is not covered by the two-user test.

### Camera

- The camera opens only when the dancer asks, without sound, and closes on finishing or leaving.
- The video stays in the browser tab's memory. Unless the dancer chooses to keep videos or save measurements, the server receives only the goal and when an attempt started and ended. A browser test checks that everything sent is small JSON.
- Local test sign-in is a pasted token kept in `sessionStorage`, which any script on the page could read. The form exists only in development builds.

### Kept videos

- Keeping is off by default. The page follows the choice, and the API enforces it, both before and after the upload.
- A file is judged by its content, not its name or declared type. Size, length, picture size and the total per person are limited.
- The video parser runs in a separate process with time and memory limits and no access to the server's settings. The memory limit applies on Linux, which includes the containers.
- If the check itself breaks, the video is not kept, and the dancer is told to try again.
- Files have random names, are served only to their owner, and are never cached.
- The database row exists before the file, and the file is deleted before the row. A crash cannot leave a video that its owner is unable to find and delete.

### Saved measurements

- Off by default, and separate from keeping videos. The API refuses a result without this choice.
- The request holds only the pliés and what measured them. Unknown fields are refused, so body positions cannot be sent by mistake.
- The numbers come from the dancer's browser and are marked as such. The server can check that they are possible, not that they are true.
- One result, or all of them, can be deleted. Turning the choice off does not delete earlier ones, and the page says so.
- Live coaching and comparing two videos send nothing.

### Gemini

- Off unless `BALLET_GEMINI_API_KEY` is set on the server. The browser never receives the key.
- The key is sent in a header, not in the address. It is kept out of logs, and out of the error shown when a setting is wrong.
- Google receives only the movement, the leg, counts and rounded differences. It never receives video, body positions, name, account or goal, and unknown fields are refused.
- The dancer agrees each time and confirms being 18 or older. The API refuses a request without this.
- Requests ask Google not to store them (`store: false`). On the free tier, Google may still use the content to improve its products, and people may read it.
- `public_demo` refuses to start with a key. Google's terms (read on 2026-12-25) do not allow free use for people in the European Economic Area, Switzerland or the United Kingdom, or in apps for people under 18.
- At most 5 requests a minute per person and 100 a day in total. The count is in memory, so a restart resets it.

### Known gaps

- Kept videos are not encrypted by the app, and their metadata is kept too. Phone videos can include the place where they were filmed.
- Turning off "keep" does not delete earlier videos. They can be deleted under Past sessions.

- No provider is connected, so the web page accepts only local test tokens.
- If the browser crashes while recording, the attempt stays "in progress" until the dancer finishes that session under Past sessions.
- There is no rate limiting, except for Gemini. Tokens with an unknown key ID can make the API fetch the provider's keys again.
- Deleting an account does not delete it at the sign-in provider, because none is connected. This must be added with the provider, or the person could still sign in, to an empty account.
- The record of a deleted account is removed only when another account is deleted after 8 days. A token valid for longer than that could create an empty account again.

## Finding body positions (implemented)

It happens on the dancer's device. Neither the video nor the positions are sent for it.

Versions 1.0 and later of the MediaPipe library report usage to Google, and its notice makes the app responsible for asking people's consent. Two measures avoid this: the version is fixed at 0.10.35, which has no such code, and a Content Security Policy in `index.html` lets scripts contact only our own server. A browser test checks that no other server is contacted and that the policy blocks one. Read the library's privacy notice before updating it.

## Proposed for the rest of v0.2

- Supabase Auth as the provider, if its projects issue `ES256` or `RS256` tokens. This needs checking.
- Uploads are limited in size, duration, type and decoding cost. Storage keys are generated, never taken from filenames.

## Retention

Raw video and derived data are separate choices. The default is not to keep raw video.

## Deletion

**Implemented for accounts:** `DELETE /api/v1/users/me` removes the profile, goals, sessions, attempts, measurements and videos.

| Step | How |
|---|---|
| Block new work | The user's row is locked, so nothing can be added |
| Finish or refuse running work | A video or result being saved holds its session's lock, so the deletion waits and then deletes it too. An upload that is still arriving is refused at the end |
| Remove files | Before the rows. After a failure the account still exists, and deleting it again finishes the work |
| Invalidate aggregates | Progress and advice are worked out from the measurements, so they go with them |
| Prevent a return | Tokens issued before the deletion are refused (ADR-30) |
| Record completion | One row with a hash of the identity and the time, saved together with the deletion |

There is no "deleting" state, because it all happens in one transaction. Work on the server that lasts longer than a request, planned for v0.5, would need one.

Videos copied into `accuracy-data/` for the accuracy check are outside the app and must be deleted by hand. Provider backups may keep data for longer, and the interface must say so unless the provider's policy has been checked.

## Reference recordings

Only recordings with recorded permission may be used. The project has no permission to publish the v1 videos. They are kept only on the developer's computer, in `local-reference/`, for private viewing. They must not be used as built-in references, test fixtures or demo material, and neither may images made from them. Git ignores that folder and all common video files.

On 2026-12-23 the videos were removed from every commit, and the cleaned `main` replaced the one on GitHub. **Unresolved:** GitHub may keep the old commits reachable by direct link until its support team clears them.
