# 3. Motion analysis and recognition

**Status: proposed for v0.3 (Plié) and v0.6 (alignment).** Nothing here is implemented.

```mermaid
flowchart LR
  P[Pose frames] --> Q[Quality check] --> N[Normalize] --> F[Features] --> S[Phases] --> O[Observations]
  F --> A[Align to reference] --> O
```

## Pose data

A `PoseFrame` has a frame ID, `timestamp_ms`, image size, coordinate space, model version, schema version and 33 landmarks. Each landmark has x, y, z, visibility, presence and **validity**.

Validity is explicit because of the worst v1 defect: missing landmarks stored as zeros became 90° angles and a score of 100. A calculation with an invalid input returns *no measurement*, never a number.

MediaPipe's z is a model estimate, not motion capture. Results that depend on depth must say so.

## Normalization

Two views are kept side by side:

- **Body-relative**: centred on the pelvis and divided by a body length that is stable for the whole clip. Used for angles and shape.
- **Camera-relative**: used for travel and sway, which centring would erase.

Short gaps may be interpolated and are marked as such. Long gaps stay missing.

## Joint angle

`theta = arccos(clip(dot(A-B, C-B) / (|A-B| |C-B|), -1, 1))`

The clip matters because rounding can produce 1.0000001, for which arccos is undefined. If either length is close to zero, the angle is invalid. Each result carries unit, timestamp, confidence and coordinate space.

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

- **Hysteresis**: different thresholds to enter and leave a state, so noise near one threshold does not cause flicker.
- **Dwell time**: a change must last a minimum time in milliseconds, not frames.
- Thresholds are movement-detection settings relative to the dancer's own range. They are not ideals of technique.

A state machine was chosen over a learned model because it needs no labelled data and every decision can be explained. It handles only movements someone has described.

## Technique registry

Each technique is a versioned YAML file listing views, landmarks, features, phases, thresholds and rules. The database row stores the version in use. The database already refuses to mark a technique as usable without a version.

## Alignment

Dynamic Time Warping: `D(i,j) = d(i,j) + min(D(i-1,j), D(i,j-1), D(i-1,j-1))`

| Variant | Time | Memory | Use |
|---|---|---|---|
| Full | O(nm) | O(nm) | Baseline for correctness |
| Banded, width w | O(nw) | O(nw) | Normal use with a path |
| Score only | O(nw) | O(w) | Ranking templates |

The band follows normalized time, so clips of different lengths align (v1 did not do this). If no valid path exists, the result is an explicit failure. Timing differences are reported separately from shape differences, since warping hides them.

## Recognition

1. The user names the technique (v0.3).
2. Templates and DTW, with *unknown* and *ambiguous* as valid answers (v0.6).
3. A learned model, only after enough consented data exists, tested on dancers not used in training.

## Acceptance for v0.3

- Known triangles give the expected angle; missing, zero-length and collinear inputs are covered.
- A clip with no dancer produces no measurements.
- Synthetic pliés at different speeds and frame rates give the right repetition count.
- Python and browser code agree on shared fixtures within a stated tolerance.
