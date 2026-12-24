# 5. Personalization engine

**Status: proposed for v0.8.** It depends on trustworthy history from v0.7.

| Memory | Holds |
|---|---|
| Profile | Goals, level, preferences |
| Performance | Compatible metrics and their quality |
| Pattern | Recurring observations with sample counts |
| Feedback | Cues delivered and responses |

The first version is a deterministic ranking of possible focuses by goal, recurrence, recency, measurement quality and preference. It returns the reason, evidence IDs, sample count, limitations and an alternative. A dancer with no history gets a focus from their chosen goal, and is told so.

**Why not an LLM or a trained model:** there is no data to train on, the ranking can be explained and tested, and it costs nothing. An LLM may later reword structured evidence. It may not add judgments, and the app must work without it.

## Compatibility

Sessions are compared only when technique, metric definition, unit, camera view, coordinate space and engine version match. Otherwise a new camera angle would look like improvement.

## Limits on claims

A metric changing after a cue does not show that the cue caused it.

## Acceptance

The same history always gives the same recommendation. Reset and deletion remove derived aggregates. Incompatible sessions are excluded.
