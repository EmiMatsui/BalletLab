# 1. Product requirements and UX

**Confirmed.** Ballet Lab helps a dancer practise, see what was observable in the movement, choose one thing to work on, and compare the next attempt. It is an educational tool. It does not diagnose injuries or replace a teacher.

| Mode | Purpose | First version |
|---|---|---|
| Technique Lab | One movement, repeated | v0.2 to v0.4, Plié only |
| Reference Comparison | Dancer against a reference | v0.6 |
| Performance Review | A sequence, with unknown sections labelled unknown | v0.6 |
| Progress Review | Compatible past sessions | v0.7 |

## First complete journey: Plié

1. Choose Plié and a goal.
2. Choose camera or upload, spoken cues on or off, and what to keep.
3. Check framing: the hips, knees and ankles must be visible.
4. Practise. At most one short cue is active at a time.
5. Review the phases, the evidence for each observation, and what could not be measured.
6. Repeat and compare the attempts.

## Rules for wording

- Describe what was observed ("your knees bent less in the third repetition"), not a verdict ("bad plié").
- A difference from a reference is a difference, not a mistake.
- When tracking is poor, say so and give no correction.
- There is no single overall score.

## Acceptance for every screen

The interface is in English (**confirmed**). It works at 375 px wide and with a keyboard. Spoken content also appears as text. Colour is never the only signal. Unavailable features say so.

**Implemented in v0.1:** a home page showing the four modes with their real availability, the technique catalog, and an error state with retry.
