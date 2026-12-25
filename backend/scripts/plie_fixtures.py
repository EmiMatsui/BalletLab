"""Print movements with the answers of the Python plié calculations.

The browser has its own copy of the calculations. Its tests read this file, so
the two copies cannot drift apart unnoticed. Run `make fixtures`.
"""

import json
import math
from dataclasses import asdict
from typing import Any

import numpy as np

from motion_engine import pose
from motion_engine.plie import PlieAnalysis, PlieSettings, analyse_plie
from motion_engine.pose import Landmark, PoseFrame
from tests.movement import film, plies, times, without

LEGS = tuple(range(pose.LEFT_HIP, pose.RIGHT_ANKLE + 1))


def movements() -> dict[str, list[PoseFrame]]:
    two, two_ms = plies(2)
    held, held_ms = plies(1, depth=95, hold_ms=700)
    at = times(two_ms, 15)
    gaps = np.random.default_rng(3).uniform(30, 120, 200)
    uneven = [float(t) for t in np.cumsum(gaps) if t < two_ms]

    def half_rise(t: float) -> float:
        return float(np.interp(t, [0, 600, 1600, 2300, 3000, 4000, 4600], [5, 5, 70, 35, 70, 5, 5]))

    clean = film(two, at)
    return {
        "two noisy pliés": film(two, at, noise_px=3),
        "uneven frame times": film(two, uneven, noise_px=2),
        "deep, held and filmed upright": film(held, times(held_ms, 15), size=(720, 1280)),
        "starts and stops halfway down": film(lambda t: two(t + 1600), times(2900, 15)),
        "rises halfway and sinks again": film(half_rise, times(4600, 15)),
        "bends one leg": film(two, at, right=lambda _: 6),
        "left knee hidden": [without(f, pose.LEFT_KNEE) for f in clean],
        "lost for half a second": [
            without(f, *LEGS) if 1400 < f.timestamp_ms < 1900 else f for f in clean
        ],
        "sitting": film(lambda t: 90 + 25 * math.sin(t / 300), times(2000, 15)),
        "too few frames": film(two, times(two_ms, 3)),
        "nobody": [without(f, *LEGS) for f in clean[:20]],
        "no frames": [],
    }


def rounded(frame: PoseFrame) -> PoseFrame:
    marks = {
        i: Landmark(round(m.x, 5), round(m.y, 5), m.visibility) for i, m in frame.landmarks.items()
    }
    return PoseFrame(round(frame.timestamp_ms, 3), frame.width, frame.height, marks)


def answer(result: PlieAnalysis) -> dict[str, Any]:
    return {
        "problem": result.problem,
        "legs": result.legs,
        "standing_bend_deg": result.standing_bend_deg,
        "phases": [[p.state, p.start_ms, p.end_ms] for p in result.phases],
        "repetitions": [
            {
                "start_ms": r.descending.start_ms,
                "bottom_start_ms": r.bottom.start_ms,
                "bottom_end_ms": r.bottom.end_ms,
                "end_ms": r.ascending.end_ms,
                "max_bend_deg": r.max_bend_deg,
                "confidence": r.confidence,
            }
            for r in result.repetitions
        ],
    }


def main() -> None:
    cases = []
    for name, filmed in movements().items():
        frames = [rounded(frame) for frame in filmed]
        cases.append(
            {
                "name": name,
                "width": frames[0].width if frames else 0,
                "height": frames[0].height if frames else 0,
                "frames": [
                    [f.timestamp_ms, {i: [m.x, m.y, m.visibility] for i, m in f.landmarks.items()}]
                    for f in frames
                ],
                "answer": answer(analyse_plie(frames)),
            }
        )
    lines = ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cases)
    print(f'{{"settings":{json.dumps(asdict(PlieSettings()))},\n"cases":[\n{lines}\n]}}')


if __name__ == "__main__":
    main()
