# 4. Feedback engine

**Status: implemented for plié**, in `frontend/src/features/coach`. It runs in the browser and is checked on synthetic movement only. No teacher has reviewed the wording or the settings.

## After an attempt

With at least 3 pliés, four things are examined:

| Focus | Measured as | Mentioned from | Called steady up to |
|---|---|---|---|
| Keeping depth to the end | First third minus last third | 10° | 4° |
| Same depth | Deepest minus shallowest | 12° | 6° |
| Steady tempo | Slowest minus quickest, as a share of the usual length | 35% | 15% |
| Way down and way up | Longer time divided by the shorter | 1.5 times | 1.2 times |

These settings decide when a difference is mentioned. They are experimental, and they are not standards of technique. **Pliés are compared only with the dancer's own others**, never with an ideal, because the app has no validated ideal.

1. **Gate.** Hidden legs, a missing standing position or fewer than 3 pliés give no feedback.
2. **Rank.** `0.5 × severity + 0.3 × recurrence + 0.2 × goal`, each from 0 to 1. The weights are experimental. Recurrence is used only for advice from history.
3. **Limit.** At most two steady points, two differences and one suggestion.

Confidence is not in the formula. It is a gate: weak measurements never reach the ranking.

Losing depth also makes the depths differ, so only the first is mentioned. While the video is on the page, each difference has a button that plays the plié it came from. Saved results have no video to play. A goal that cannot be measured, such as "heels down", is admitted instead of ignored.

## Live cues

The coach shows and, if chosen, speaks the number of each plié. From the third on it may add one remark: shallower or quicker than usual. It also says when it cannot see the legs.

- At least 4 seconds between remarks, and 12 before the same one again.
- The remark about the dancer's goal goes first.
- The countdown waits until the coach is ready or has given up, so the first pliés are counted.
- A device that is too slow to count is told so.
- A new cue replaces one still being spoken, so none is late.
- The voice can be muted while recording. Everything spoken is also shown.
- Only a voice stored on the device is used, because some browser voices send the text to a company.

If half a second or more of the video could not be recognized, the page says how much, because pliés there are missing from the count.

## Comparing attempts

An attempt is compared with the last measured one in the same practice that has at least 3 pliés and shows the same legs. If there is none, nothing is said.

## Not built

- Feedback events are not stored. They are worked out again from the saved pliés, so there is one source of truth. The version of the rules is therefore not stored either: older results are described with the current rules.
- There is no record of which cues were shown or heard, and no way to respond to one.
- Turnout, heels, posture and arms are not measured. The page says so.
