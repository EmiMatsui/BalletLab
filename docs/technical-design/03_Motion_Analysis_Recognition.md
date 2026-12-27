# 3. Motion analysis and recognition

**Status:** the plié calculations are implemented in `backend/motion_engine` and tested on synthetic movement only. The browser finds body positions in a finished video, draws them, and counts and measures pliés with its own copy of the calculations. Results can be saved with permission. Two pliés can be aligned and compared. What is still proposed is marked below.

| Part | Status |
|---|---|
| Knee angle, landmark validity | Implemented |
| Plié phases and repetitions, from a finished recording | Implemented |
| Body positions from a finished video, in the browser (`frontend/src/features/motion`) | Implemented |
| Body-relative and camera-relative views, other features | Proposed for v0.3 |
| The same calculations in the browser (`frontend/src/features/motion/plie.ts`) | Implemented |
| Storing results, with permission | Implemented |
| Technique registry file | Proposed for the second technique |
| Live counting (`frontend/src/features/coach/LiveCoach.tsx`) | Implemented |
| Alignment of two pliés (`frontend/src/features/compare`) | Implemented |
| Recognition of other movements | Proposed; needs permitted recordings |

```mermaid
flowchart LR
  P[Pose frames] --> Q[Quality check] --> N[Normalize] --> F[Features] --> S[Phases] --> O[Observations]
  F --> A[Align to reference] --> O
```

## Pose data

A `PoseFrame` has a frame ID, `timestamp_ms`, image size, coordinate space, model version, schema version and 33 landmarks. Each landmark has x, y, z, visibility, presence and **validity**. The code has only the parts used so far: time, image size, x, y and visibility. A landmark that was not found is absent.

Validity is explicit because of the worst v1 defect: missing landmarks stored as zeros became 90° angles and a score of 100. A calculation with an invalid input returns *no measurement*, never a number.

### Finding positions in the browser

1. The dancer presses **Find my pliés**. Nothing runs before that.
2. MediaPipe Pose Landmarker (full model, version 0.10.35) loads from our own server, about 20 MB. It uses the graphics chip, or the processor if that chip cannot run the model. Both need WebGL; without it, the page says so.
3. The video plays out of sight, and about 15 frames a second are checked, each with its real time in the video. On a slow device it plays slower, so frames are not missed. If the browser still leaves out more than 250 ms, the app goes back once and plays that part at half the speed. A gap in the video itself stays, and the page says what could not be recognized. Without a real graphics chip, the model runs on the processor (ADR-31). It pauses while the tab is hidden.
4. A frame without a person is stored as empty. Points that are hidden or outside the picture are not drawn or counted.

The [model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf) says the model is for one person, no more than 4 metres away, with the head visible. On its test photos the full model placed 91.8% of joints correctly, the lite model 87.0%. Those were not photos of ballet.

MediaPipe's z is a model estimate, not motion capture. Results that depend on depth must say so.

## Normalization

Two views are kept side by side:

- **Body-relative**: centred on the pelvis and divided by a body length that is stable for the whole clip. Used for angles and shape.
- **Camera-relative**: used for travel and sway, which centring would erase.

Short gaps may be interpolated and are marked as such. Long gaps stay missing.

## Joint angle

`theta = arccos(clip(dot(A-B, C-B) / (|A-B| |C-B|), -1, 1))`

The clip matters because rounding can produce 1.0000001, for which arccos is undefined. If either length is close to zero, the angle is invalid. MediaPipe gives x as a share of the width and y as a share of the height, so both are first turned into pixels. Otherwise the angle would depend on the shape of the picture. Each result carries unit, timestamp, confidence and coordinate space.

## Plié phases: a finite state machine

```mermaid
stateDiagram-v2
  [*] --> UNKNOWN
  UNKNOWN --> READY: legs steady and visible
  READY --> DESCENDING: knees bending
  DESCENDING --> BOTTOM: bending stops
  BOTTOM --> ASCENDING: knees extending
  ASCENDING --> READY: legs steady (one repetition)
  READY --> UNKNOWN: tracking lost
  DESCENDING --> UNKNOWN: tracking lost
  BOTTOM --> UNKNOWN: tracking lost
  ASCENDING --> UNKNOWN: tracking lost
```

The code works on a finished recording, so it can wait until a movement ends before dividing it:

1. Use both legs if they are visible in enough frames, otherwise the clearer one, for the whole recording.
2. Smooth with a median over 100 ms on either side. Break the recording where tracking is lost for more than 250 ms.
3. Take the dancer's own standing position as the starting level. If they never stand, measure nothing.
4. Follow each movement from standing back to standing. The bottom is everything within 5 degrees of the lowest point.
5. Leave as *unknown* any movement that is cut off, too small, too short, rises and sinks again, bends mostly one leg, leaves the hips where they are, or moves one foot away from the other.

### How deep a plié is

The knee angle in the picture shows *when* the knees bend, but not how far: a turned-out knee that points at the camera looks straight. The depth comes from the distance between hip and ankle instead. With a thigh and lower leg of about equal length:

`bend = 2 · arccos(distance at the bottom / distance when straight)`

That distance is almost vertical, so it shrinks by the same share wherever the camera stands. The two legs are averaged. The hips must also sink by at least 30% of what the bend would give. Without that check, one visible leg lifted into a retiré looked like a plié (ADR-36).

- **Hysteresis**: different thresholds to enter and leave a state, so noise near one threshold does not cause flicker.
- **Dwell time**: a change must last a minimum time in milliseconds, not frames.
- Thresholds are movement-detection settings relative to the dancer's own standing position. They are not ideals of technique.

A state machine was chosen over a learned model because it needs no labelled data and every decision can be explained. It handles only movements someone has described.

### Two copies that must agree

The browser has a TypeScript copy, so the body positions never leave the device. `make fixtures` writes 12 movements and Python's answers to `shared/test_fixtures/plie.json`. The Python tests and the browser tests both compare themselves with that file: the settings and phase times exactly, and angles to within 0.000001 degrees.

The settings carry a version. The database stores it with the technique, and a test checks that they match.

### Limits

- The camera must be level and still. A tilted camera, or a dancer who moves towards it during a plié, changes the lengths.
- Small bends are less exact than deep ones, because a leg gets only 3% shorter in the first 30 degrees.
- Feet far apart, seen from the side, make a plié look a little deeper than it is.
- It finds knee bends, so it cannot tell a plié from a squat. The dancer names the technique.
- Quick pliés measure 1 to 3 degrees too shallow because of the smoothing. Those that last less than half a second are not counted.
- The page shows bends to the nearest 5 degrees, so that it does not suggest more accuracy than it has.
- The settings come from synthetic movement. They have not been checked on real dancers.

On 2026-12-23, 12 synthetic recordings of four pliés were counted correctly in each of these cases: 5 to 30 frames per second, noise up to 12 pixels on a 158-pixel thigh, and depths from 30 to 130 degrees. This shows that the calculation works. It says nothing about accuracy on real people.

On 2026-12-24, a drawn figure doing three pliés was filmed in Chrome, its positions were found by the app's code, and the plié calculations counted three. The deepest bends were 60, 60 and 92 degrees, where 60, 60 and 90 were drawn. A drawing is much easier than a real dancer.

### Measured on a drawn 3D dancer

`make drawings` draws a dancer in three dimensions, films nine movements from nine sides, and compares the app's answers with the known ones. On 2026-12-26, with the same pictures:

| | Old rules | New rules |
|---|---|---|
| Movements found, of 144 | 96 | 104 |
| Given a wrong name | 16 | 3 |
| Error of the knee bend in pliés | typically 30°, at most 54° | typically 6°, at most 18° |
| Error of the leg angle | typically 8°, at most 17° | typically 7°, at most 15° |

The rules were chosen mostly on other camera positions, and on other sizes of movement. **This says nothing about accuracy on real dancers.** Relevés, retirés and movements to the side are still mostly missed from the side.

The heavier MediaPipe model was tried on two earlier sets of pictures. With the new rules it found 164 of 224 movements with 5 wrong names, and the present one 176 with 1 (ADR-37).

## Technique registry

The four newer movements are entries in one list in `frontend/src/features/motion/movements.ts`: a number to follow over time, settings, and a test that tells the movement apart from others with the same number. One calculation (`cycles.ts`) finds each departure from rest and return. Plié uses the same calculation. The specification suggests YAML files; code was chosen because the tests that tell movements apart are not just thresholds (ADR-32). The database row stores the version in use. The database already refuses to mark a technique as usable without a version.

## Alignment

Dynamic Time Warping: `D(i,j) = d(i,j) + min(D(i-1,j), D(i,j-1), D(i-1,j-1))`

| Variant | Time | Memory | Use |
|---|---|---|---|
| Full | O(nm) | O(nm) | Baseline for correctness |
| Banded, width w | O(nw) | O(nw) | Normal use with a path |
| Score only | O(nw) | O(w) | Ranking templates |

The band follows normalized time, so clips of different lengths align (v1 did not do this). If no valid path exists, the result is an explicit failure. Timing differences are reported separately from shape differences, since warping hides them.

### What is implemented

The Compare page aligns the knee bend of one plié with another, in the browser. Each curve is resampled to 60 points in its own time. A band of 25% limits how far a moment may be moved. Time and memory are O(n × band). Tests compare the result with a plain, unbanded version.

Matching moment by moment also hides part of a real difference in depth, because each moment is matched with the most similar one. The page therefore shows the deepest bend and the times of each phase separately. The score-only version is not built, because nothing ranks templates yet.

## Live counting

The live coach checks about 15 frames a second while recording, and repeats the same plié calculation on everything seen so far, four times a second. One calculation serves both uses. Each frame is finished before the next is taken, so a slow device skips frames instead of queueing them. The count after the recording can differ, because different frames were checked.

## Other movements (implemented, experimental)

| Movement | Number followed | What tells it apart |
|---|---|---|
| Relevé | Ankles above toes, as a share of the lower leg | The hips go up clearly, and the toes of both feet stay down |
| Tendu | Angle of one leg from vertical, below 45° | The other leg does not lean along, and the knee stays below 60° |
| Grand battement | The same angle, from 45° | The same |
| Retiré | Height of one foot, as a share of the lower leg | The knee is bent, and the foot is near the other leg and not far above its knee |

A leg that points partly at the camera looks both short and low. If between 60% and 90% of its length shows, the real angle is worked out from how far the ankle is below the hip, and that angle decides between a tendu and a battement. If less shows, the movement gets no name, because a straight leg and a bent one look alike there.

Both legs must be visible. For tendu, battement and relevé, the bend of the knees is compared with the same dancer standing. A straight leg looks straight from every direction, so an apparent bend is not caused by the camera's position.

Turns, jumps and arabesques are not included. Turning hides the legs, landing cannot be judged at this frame rate, and one camera cannot measure an arabesque from every side.

**Known limits:** a leg that points at the camera is not measured, and a low one that points partly at it reads too low. A dégagé counts as a tendu, and any straight lift from 45° as a battement. MediaPipe can swap left and right, especially from the side.

On 2026-12-25, a drawn figure was checked with the real body position model. Legs drawn at 25° and 80° measured 24° and 78°, and knees drawn with 25° to 30° of bend measured 23° to 27°. All repetitions were found in 11 of 12 series of known movements; relevés drawn very small were not found. This says nothing about real dancers.

## Recognition

**Implemented for Performance Review.** Every definition is tried on the whole video. If one matches, the part gets its name. If two match the same moment, the part is *not recognized*, both are offered, and the dancer decides. Movement of half a second or more that matches nothing is also *not recognized*, and time without visible legs is shown as such. The dancer can correct every name. A corrected name brings feedback only if the app had measured that movement there.

The plan by milestone:


1. The user names the technique (v0.3).
2. Rules as above (now). Templates and DTW, with *unknown* and *ambiguous* as valid answers (v0.6).
3. A learned model, only after enough consented data exists, tested on dancers not used in training.

## Acceptance for v0.3

- Known triangles give the expected angle; missing, zero-length and collinear inputs are covered.
- A clip with no dancer produces no measurements.
- Synthetic pliés at different speeds and frame rates give the right repetition count.
- Python and browser code agree on shared fixtures within a stated tolerance.
