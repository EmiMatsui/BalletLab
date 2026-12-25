"""Finds pliés in a finished recording and divides each into phases.

It measures and does not judge. Angles are as seen in the flat picture: a knee
that bends towards the camera looks straighter than it is. It finds knee bends
that start and end standing, so it cannot tell a plié from a squat.

frontend/src/features/pose/plie.ts is a copy for the browser. Change both, then
run `make fixtures`.
"""

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from enum import StrEnum
from itertools import pairwise
from statistics import median

from motion_engine import pose
from motion_engine.pose import PoseFrame, joint_angle


@dataclass(frozen=True, slots=True)
class PlieSettings:
    """Settings for detecting movement. None of them describes a good plié.

    They were chosen on synthetic movement and still need checking on real dancers.
    """

    version: str = "1"  # stored with the technique; raise it when a setting changes
    min_visibility: float = 0.5
    min_coverage: float = 0.6  # share of frames in which the legs must be measurable
    max_gap_ms: float = 250  # a longer gap breaks the recording into separate pieces
    smoothing_ms: float = 100  # each value becomes the median of this long on either side
    max_standing_bend: float = 30  # bent further than this is not standing
    standing_ms: float = 150  # how long to stand before a plié can be recognized
    # Degrees above the dancer's own standing position. Leaving takes more than
    # returning, so noise near one limit cannot switch back and forth.
    leave_standing: float = 10
    return_standing: float = 5
    min_depth: float = 20
    min_duration_ms: float = 500
    bottom_band: float = 5  # the bottom is everything this close to the lowest point
    max_reversal: float = 15  # rising and sinking again by this much is not one plié
    min_leg_ratio: float = 0.5  # in a plié both legs bend; in a step mostly one does


class State(StrEnum):
    UNKNOWN = "unknown"
    READY = "ready"
    DESCENDING = "descending"
    BOTTOM = "bottom"
    ASCENDING = "ascending"


class Problem(StrEnum):
    """Why nothing was measured. This is different from measuring zero pliés."""

    LEGS_NOT_VISIBLE = "legs_not_visible"
    TRACKING_TOO_BROKEN = "tracking_too_broken"
    NO_STANDING_POSITION = "no_standing_position"


class Legs(StrEnum):
    BOTH = "both"
    LEFT = "left"
    RIGHT = "right"


@dataclass(frozen=True, slots=True)
class Phase:
    state: State
    start_ms: float
    end_ms: float


@dataclass(frozen=True, slots=True)
class Repetition:
    descending: Phase
    bottom: Phase
    ascending: Phase
    # 0 is a straight leg. Smoothing trims the tip of a quick plié by 1 to 3 degrees.
    max_bend_deg: float
    confidence: float  # the lowest visibility among the landmarks used


@dataclass(frozen=True, slots=True)
class PlieAnalysis:
    problem: Problem | None
    legs: Legs | None = None
    standing_bend_deg: float | None = None
    phases: tuple[Phase, ...] = ()
    repetitions: tuple[Repetition, ...] = ()


@dataclass(frozen=True, slots=True)
class _Leg:
    bend: float
    visibility: float


@dataclass(frozen=True, slots=True)
class _Sample:
    ms: float
    bend: float
    legs: tuple[_Leg, ...]


_LEG_POINTS = {
    Legs.LEFT: (pose.LEFT_HIP, pose.LEFT_KNEE, pose.LEFT_ANKLE),
    Legs.RIGHT: (pose.RIGHT_HIP, pose.RIGHT_KNEE, pose.RIGHT_ANKLE),
}


def analyse_plie(frames: Sequence[PoseFrame], settings: PlieSettings | None = None) -> PlieAnalysis:
    settings = settings or PlieSettings()
    if any(b.timestamp_ms <= a.timestamp_ms for a, b in pairwise(frames)):
        raise ValueError("frame timestamps must increase")

    legs, samples = _choose_legs(frames, settings)
    if legs is None:
        return PlieAnalysis(Problem.LEGS_NOT_VISIBLE)
    pieces = [_smooth(piece, settings.smoothing_ms) for piece in _split(samples, settings)]
    pieces = [piece for piece in pieces if piece[-1].ms - piece[0].ms >= settings.standing_ms]
    if not pieces:
        return PlieAnalysis(Problem.TRACKING_TOO_BROKEN, legs)

    bends = sorted(sample.bend for piece in pieces for sample in piece)
    standing = bends[len(bends) // 20]  # nearly the straightest, ignoring a stray value
    if standing > settings.max_standing_bend:
        return PlieAnalysis(Problem.NO_STANDING_POSITION, legs)

    known: list[Phase] = []
    repetitions: list[Repetition] = []
    for piece in pieces:
        for found in _walk(piece, standing, settings):
            if isinstance(found, Repetition):
                repetitions.append(found)
                known += [found.descending, found.bottom, found.ascending]
            else:
                known.append(found)
    whole = (frames[0].timestamp_ms, frames[-1].timestamp_ms)
    return PlieAnalysis(
        None, legs, standing, tuple(_fill_unknown(known, *whole)), tuple(repetitions)
    )


def _measure_leg(frame: PoseFrame, leg: Legs, settings: PlieSettings) -> _Leg | None:
    ids = _LEG_POINTS[leg]
    hip, knee, ankle = (frame.point(i, settings.min_visibility) for i in ids)
    if hip is None or knee is None or ankle is None:
        return None
    angle = joint_angle(hip, knee, ankle)
    if angle is None:
        return None
    return _Leg(180 - angle, min(frame.landmarks[i].visibility for i in ids))


def _choose_legs(
    frames: Sequence[PoseFrame], settings: PlieSettings
) -> tuple[Legs | None, list[_Sample]]:
    """Use the same legs for the whole recording.

    Changing between one leg and the average of two would look like movement.
    """
    left = [_measure_leg(frame, Legs.LEFT, settings) for frame in frames]
    right = [_measure_leg(frame, Legs.RIGHT, settings) for frame in frames]
    both: list[_Sample] = []
    single: dict[Legs, list[_Sample]] = {Legs.LEFT: [], Legs.RIGHT: []}
    for frame, a, b in zip(frames, left, right, strict=True):
        if a and b:
            both.append(_Sample(frame.timestamp_ms, (a.bend + b.bend) / 2, (a, b)))
        for leg, value in ((Legs.LEFT, a), (Legs.RIGHT, b)):
            if value:
                single[leg].append(_Sample(frame.timestamp_ms, value.bend, (value,)))
    needed = max(1, settings.min_coverage * len(frames))
    if len(both) >= needed:
        return Legs.BOTH, both
    best = max(single, key=lambda leg: len(single[leg]))
    return (best, single[best]) if len(single[best]) >= needed else (None, [])


def _split(samples: list[_Sample], settings: PlieSettings) -> list[list[_Sample]]:
    """Break at long gaps. Across a short one, the real timestamps are enough."""
    pieces: list[list[_Sample]] = [[samples[0]]]
    for before, sample in pairwise(samples):
        if sample.ms - before.ms > settings.max_gap_ms:
            pieces.append([])
        pieces[-1].append(sample)
    return pieces


def _smooth(piece: list[_Sample], reach_ms: float) -> list[_Sample]:
    """A median by time, so the effect is the same at every frame rate."""
    smoothed = []
    first = last = 0
    for sample in piece:
        while piece[first].ms < sample.ms - reach_ms:
            first += 1
        while last < len(piece) and piece[last].ms <= sample.ms + reach_ms:
            last += 1
        near = piece[first:last]
        smoothed.append(_Sample(sample.ms, median(s.bend for s in near), sample.legs))
    return smoothed


def _walk(
    piece: list[_Sample], standing: float, settings: PlieSettings
) -> Iterator[Phase | Repetition]:
    """Follow one piece through unknown, standing and moving.

    Whatever is not returned is unknown: the time before the dancer first stands
    still, a movement that is cut off, and one that is not clearly a plié.
    """
    leave = standing + settings.leave_standing
    back = standing + settings.return_standing
    began: int | None = None  # where the current stretch of standing began
    ready = False  # stood long enough to trust what follows
    stood = 0  # the latest sample at standing height
    for i, sample in enumerate(piece):
        if sample.bend > back:
            if not ready:
                began = None
            continue
        if began is None:
            began = i
        movement = piece[stood : i + 1]
        if ready and max(s.bend for s in movement) > leave:
            yield Phase(State.READY, piece[began].ms, piece[stood].ms)
            began = i
            if repetition := _divide(movement, standing, settings):
                yield repetition
        stood = i
        ready = ready or sample.ms - piece[began].ms >= settings.standing_ms
    if ready and began is not None:
        yield Phase(State.READY, piece[began].ms, piece[stood].ms)


def _divide(movement: list[_Sample], standing: float, settings: PlieSettings) -> Repetition | None:
    """Divide one movement, from standing to standing, or refuse it."""
    bends = [sample.bend for sample in movement]
    deepest = max(bends)
    start, end = movement[0].ms, movement[-1].ms
    if deepest - standing < settings.min_depth or end - start < settings.min_duration_ms:
        return None
    lowest = bends.index(deepest)
    # Sinking then rising should each go one way, apart from small wobbles.
    if max(_reversal(bends[: lowest + 1]), _reversal(bends[lowest:][::-1])) > settings.max_reversal:
        return None
    in_bottom = [i for i, bend in enumerate(bends) if bend >= deepest - settings.bottom_band]
    bottom = movement[in_bottom[0] : in_bottom[-1] + 1]
    if len(movement[0].legs) == 2:
        first, second = (median(s.legs[n].bend for s in bottom) for n in (0, 1))
        if min(first, second) < settings.min_leg_ratio * max(first, second):
            return None
    return Repetition(
        Phase(State.DESCENDING, start, bottom[0].ms),
        Phase(State.BOTTOM, bottom[0].ms, bottom[-1].ms),
        Phase(State.ASCENDING, bottom[-1].ms, end),
        deepest,
        min(leg.visibility for sample in movement for leg in sample.legs),
    )


def _reversal(rising: list[float]) -> float:
    """The largest drop in a series that should only rise."""
    highest, drop = rising[0], 0.0
    for value in rising:
        highest = max(highest, value)
        drop = max(drop, highest - value)
    return drop


def _fill_unknown(known: list[Phase], start: float, end: float) -> Iterator[Phase]:
    """A timeline without holes: whatever was not recognized is unknown."""
    at = start
    for phase in known:
        if phase.start_ms > at:
            yield Phase(State.UNKNOWN, at, phase.start_ms)
        if phase.end_ms > phase.start_ms:
            yield phase
        at = phase.end_ms
    if end > at:
        yield Phase(State.UNKNOWN, at, end)
