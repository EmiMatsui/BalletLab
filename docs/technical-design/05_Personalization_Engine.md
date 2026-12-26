# 5. Personalization engine

**Status: a first version is implemented** in `frontend/src/features/coach/recommend.ts` and shown under Progress. It is a set of rules, not a trained model or an LLM, and the page does not call it AI.

| Memory | Where it comes from |
|---|---|
| Profile | Goals in the dancer's settings |
| Performance | Saved plié measurements, at most the newest 100 |
| Pattern | Worked out from those when the page opens; not stored |
| Feedback | Not built |

## Choosing a focus

1. Keep the attempts with at least 3 pliés that used the same calculation version and body position model as the newest. Of those, keep the legs seen most often in the newest 10, so that one video from the side does not hide the rest. The page says how many were left out.
2. Look at the newest 10. Each counts 0.85 times as much as the one after it.
3. For each focus that stood out, combine its share of attempts, its average severity and whether it is one of the dancer's goals.
4. Show the best, the reason, links to the attempts, and an alternative. With fewer than 3 attempts it is called an early guess.

With no history, the dancer's own goal is the starting point. If nothing stood out, the page says so.

**Why not an LLM or a trained model:** there is no data to train on, the rules can be explained and tested, and they cost nothing. An LLM may later reword structured evidence. It may not add judgments, and the app must work without it.

## Reset

Nothing but the measurements is stored. Deleting them all, under Settings, therefore resets the advice completely.

## Limits

- The camera's position is not known, so it cannot be used to separate attempts. The page asks the dancer to film from the same place.
- A smaller difference means more even pliés, not better ones.
- A number that changes after advice does not show that the advice caused it.
