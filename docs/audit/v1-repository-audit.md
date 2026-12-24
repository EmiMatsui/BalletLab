# Ballet Lab v1: repository audit

Audited commit: `448a0c8` (`main`, 2026-01-11). It was `e4caa2f` until 2026-12-23, when the videos were removed from the Git history and every commit got a new ID. The v1 code is now in [`legacy/v1`](../../legacy/v1), moved with `git mv`, so `git log --follow` still works.

**How to read the evidence column.** *Reproduced* means the code was run and showed the defect. *Read* means it was found by reading the code and has not been run. The numbered probes can be rerun with `python legacy/probes/reproduce_findings.py legacy/v1`.

## What v1 does

A FastAPI app takes two MP4 uploads, extracts MediaPipe poses from every second frame, centres and scales them, aligns them with banded DTW, compares six joint angles, and returns a score, fixed Japanese tips and optional ChatGPT text. The front end is plain HTML and JavaScript.

## Findings

### The result can be wrong

| # | Finding | Evidence |
|---|---|---|
| 1 | Two videos in which no dancer is detected score **100.0**. Frames without a pose are stored as zeros, and the angle formula turns zeros into 90° for every joint. | Reproduced, probes 1 and 2 |
| 2 | The bundled demo compares a video with itself: `ideal.mp4` and `user.mp4` have the same checksum. The rendered "Score: 100.0" says nothing about accuracy. | Reproduced, checksum |
| 3 | When the user's clip is longer, the end is misaligned. With the same motion at 100 and 130 frames, 21 user frames map to the last reference frame and the mean error is 5.1 frames. The band follows `i = j` instead of the slope between the two lengths. | Reproduced, probe 3 |
| 4 | When the user's clip is much shorter (100 and 60 frames), DTW finds no path and silently returns a linear stretch. The caller cannot tell. | Reproduced, probe 3 |
| 5 | A one-frame drop in hip confidence changes the coordinate origin for that frame, so every landmark jumps (0.39 shoulder widths in the probe). | Reproduced, probe 5 |
| 6 | The score is `100 - mean angle error`. It has no validated meaning, and it treats any difference from the reference as a mistake. | Read |
| 7 | Cues ignore direction and context: any knee difference over 5° says "straighten the knee", which is wrong advice at the bottom of a plié. | Read |
| 8 | Timestamps are discarded. Variable frame rates and speed differences cannot be measured. | Read |
| 9 | ChatGPT receives joint *names* but no differences, so its specific advice has no evidence behind it. | Read |

### The app can fail

| # | Finding | Evidence |
|---|---|---|
| 10 | **Users never see their result.** After analysis the browser goes to `/result.html`, which returns 404. The route is `/result`, and the script only draws the result when the path ends in `result.html`. | Reproduced (status codes) |
| 11 | Each analysis uploads both videos three times and runs the whole pipeline three times, once per endpoint. | Read |
| 12 | `async` endpoints run blocking video work, so one analysis stops the server from answering anyone else. | Read |
| 13 | Uploads are read fully into memory with no size, duration or type limit. | Read |
| 14 | A failure while saving the second upload leaves a temporary file behind. | Read |

### Security, privacy and maintenance

| # | Finding | Evidence |
|---|---|---|
| 15 | No authentication, and CORS allows every origin with credentials. | Read |
| 16 | ChatGPT text and raw exception messages are inserted as HTML, which allows script injection and can leak internal details. | Read |
| 17 | Dependencies are mostly unpinned. `dtw-python`, `jinja2` and the `savgol_filter` import are unused. There are no tests, CI or README. | Read |
| 18 | About 143 MB of video is committed to a public repository. The footage looks like a captioned instructional video, and the owner has confirmed there is no permission to publish it. | Files and thumbnails inspected; confirmed by the owner |

No API keys were found in a pattern search of the Python, JavaScript, YAML and text files across the full history.

## What to reuse

| v1 code | Decision |
|---|---|
| `analyzer._angle` | Keep the formula. Add validity: return "no measurement" for missing or zero-length vectors. |
| `normalizer._center_scale_frame` | Keep the pelvis-centred, body-scaled idea. Use a stable scale for the clip, and keep camera-relative data separately. |
| `aligner.simple_dtw_band` | Keep as the baseline to benchmark against. Rewrite the band, missing-data handling and failure reporting. |
| `normalizer.ema_smooth` | Rewrite to use timestamps. A fixed alpha changes behaviour with frame rate. |
| `feedback.generate_feedback` cooldown | Keep the idea, move it to time instead of frames. |
| `visualizer._draw_skeleton` | Keep the confidence-gated drawing idea, in a browser canvas. |
| Score, joint-name cues, ChatGPT prompt, HTML front end | Do not carry over. |

## Migration strategy

1. v1 stays at commit `448a0c8` on `main`, without its videos, and readable in `legacy/v1`.
2. Version 2 is built beside it on the branch `v2/foundation`. Nothing imports from `legacy/`.
3. Useful algorithms are ported in v0.3 and v0.6, each with tests that would have caught the defects above.
4. `legacy/v1` can be deleted once those ports are done. Git history keeps it.

**Before merging to `main`:** Render is no longer used, and `render.yaml` has been removed (it remains in history). Switch off any old Render service in its dashboard. The videos were removed from every commit on 2026-12-23.
