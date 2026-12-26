# 1. Product requirements and UX

**Confirmed.** Ballet Lab helps a dancer practise, see what was observable in the movement, choose one thing to work on, and compare the next attempt. It is an educational tool. It does not diagnose injuries or replace a teacher.

| Mode | Purpose | First version |
|---|---|---|
| Technique Lab | One movement, repeated | v0.2 to v0.4 for Plié; four more movements in v0.6 |
| Reference Comparison | Dancer against a reference | v0.6 |
| Performance Review | A sequence, with unknown sections labelled unknown | v0.6, first version works |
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

**Implemented:** a home page showing the four modes with their real availability, the technique catalog, and an error state with retry.

**Implemented, camera practice:**

```mermaid
stateDiagram-v2
  [*] --> Setup
  Setup --> Ready: camera allowed
  Setup --> Setup: camera blocked, missing or busy (explained)
  Ready --> Countdown
  Countdown --> Ready: cancel
  Countdown --> Recording: after 5 seconds, once the live coach is ready or has given up
  Recording --> Review: stop, 60-second limit or camera unplugged
  Recording --> Ready: discard
  Review --> Countdown: record again
  Ready --> Finished
  Review --> Finished
```

Instead of recording, the dancer can choose a video from the device. It goes straight to Review. With "Keep my videos on the server" turned on, Review also sends the video and offers to delete it again.

**Implemented, past sessions and settings:** the dancer can list sessions, open one, watch or delete a kept video, delete a whole session, and finish a session that a crash left open. Deleting always says what will be lost and asks first, with Cancel as the focused choice. Settings hold experience, goals and the choice to keep videos. Goals are suggested when a practice starts. Whether to save measurements is a separate choice from keeping videos. The choice of spoken cues is on the Practice page, next to the live coach.

**Implemented, deleting the account:** Settings offers it, lists what will be lost, and asks first. Afterwards the dancer is signed out, also in other tabs, and can start again with an empty account.

**Implemented, coaching:** feedback after each attempt, a live coach while recording, comparing two videos, and progress with one suggested focus. Documents 4 and 5 describe the rules.

The countdown gives the dancer time to step back. The preview is mirrored, which is what people expect from a mirror. The replay is not, and the page says so.
