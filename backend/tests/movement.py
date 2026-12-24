"""Made-up body positions with known answers. No real person was recorded."""

import math
from collections.abc import Callable, Iterable

import numpy as np

from motion_engine import pose
from motion_engine.pose import Landmark, PoseFrame

Bend = Callable[[float], float]  # time in ms to knee bend in degrees


def plies(
    count: int,
    *,
    depth: float = 60,
    move_ms: float = 1000,
    hold_ms: float = 0,
    rest_ms: float = 600,
    standing: float = 6,
) -> tuple[Bend, float]:
    """Rest, then (down, hold, up, rest) for each plié. Also returns the total time."""
    cycle = 2 * move_ms + hold_ms + rest_ms

    def bend(t: float) -> float:
        t -= rest_ms
        if t < 0 or t >= count * cycle:
            return standing
        t %= cycle
        if t < move_ms:
            share = t / move_ms
        elif t < move_ms + hold_ms:
            share = 1
        else:
            share = max(0, 1 - (t - move_ms - hold_ms) / move_ms)
        return standing + (depth - standing) * (1 - math.cos(math.pi * share)) / 2

    return bend, rest_ms + count * cycle


def times(duration_ms: float, fps: float = 30) -> list[float]:
    return [i * 1000 / fps for i in range(int(duration_ms * fps / 1000) + 1)]


def film(
    left: Bend,
    at: Iterable[float],
    *,
    right: Bend | None = None,
    size: tuple[int, int] = (1280, 720),
    noise_px: float = 0,
) -> list[PoseFrame]:
    """A dancer seen from the front with turned-out legs, so the knees move sideways."""
    width, height = size
    random = np.random.default_rng(1)
    bone = height * 0.22
    frames = []
    for t in at:
        marks: dict[int, Landmark] = {}
        for ids, side, bend in (
            ((pose.LEFT_HIP, pose.LEFT_KNEE, pose.LEFT_ANKLE), 1, left),
            ((pose.RIGHT_HIP, pose.RIGHT_KNEE, pose.RIGHT_ANKLE), -1, right or left),
        ):
            half = math.radians(bend(t) / 2)
            x, floor = width / 2 + side * 20, height * 0.9
            points = (
                (x, floor - 2 * bone * math.cos(half)),
                (x + side * bone * math.sin(half), floor - bone * math.cos(half)),
                (x, floor),
            )
            for landmark_id, point in zip(ids, points, strict=True):
                px, py = np.array(point) + random.normal(0, noise_px, 2)
                marks[landmark_id] = Landmark(float(px) / width, float(py) / height, 0.9)
        frames.append(PoseFrame(t, width, height, marks))
    return frames


def without(frame: PoseFrame, *landmark_ids: int) -> PoseFrame:
    kept = {i: mark for i, mark in frame.landmarks.items() if i not in landmark_ids}
    return PoseFrame(frame.timestamp_ms, frame.width, frame.height, kept)
