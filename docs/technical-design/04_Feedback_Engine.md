# 4. Feedback engine

**Status: proposed for v0.4.**

Feedback starts from a structured event: what was measured, its unit, what it was compared with, when it happened, confidence, coverage, the rule version and supporting evidence. Text is produced from the event, so every sentence can be traced to a measurement.

## Order of decisions

1. **Gate.** Too little confidence or coverage: produce no correction.
2. **Rank.** `confidence * (w1*severity + w2*recurrence + w3*goal_relevance)`, with inputs from 0 to 1. The weights are experimental configuration.
3. **Limit.** Show a few items.

The gate comes first because a weighted sum could otherwise let high severity hide poor evidence.

## Live cues

Global cooldown, per-rule cooldown, duplicate suppression, mute, and cancellation of cues whose moment has passed. All limits use time, not frames. The clock is passed in so tests do not wait.

## What happened to a cue

Generated, eligible, suppressed, displayed, speech started and user response are recorded as different facts. Generating a cue is not evidence that the dancer heard it.

## Acceptance

Poor tracking yields no corrections. A repeated error does not repeat its cue within the cooldown. Every displayed item links to its evidence. Everything spoken is also shown.
