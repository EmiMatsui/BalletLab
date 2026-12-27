import ast
import json
import math
import sys
from collections.abc import Callable
from dataclasses import asdict
from itertools import pairwise
from pathlib import Path

import numpy as np
import pytest

import motion_engine
from motion_engine import pose
from motion_engine.plie import Legs, PlieAnalysis, PlieSettings, Problem, State, analyse_plie
from motion_engine.pose import Landmark, Point, PoseFrame, joint_angle
from scripts.plie_fixtures import answer
from tests.movement import Bend, film, plies, times, without

LEFT_LEG = (pose.LEFT_HIP, pose.LEFT_KNEE, pose.LEFT_ANKLE)
ALL_LEGS = (*LEFT_LEG, pose.RIGHT_HIP, pose.RIGHT_KNEE, pose.RIGHT_ANKLE)


def test_engine_depends_only_on_the_standard_library() -> None:
    for file in Path(motion_engine.__path__[0]).glob("**/*.py"):
        for node in ast.walk(ast.parse(file.read_text())):
            names = [a.name for a in node.names] if isinstance(node, ast.Import) else []
            if isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            for name in names:
                root = name.split(".")[0]
                assert root == "motion_engine" or root in sys.stdlib_module_names, (file, name)


# --- Angles


@pytest.mark.parametrize(
    ("a", "b", "c", "expected"),
    [
        ((1, 0), (0, 0), (0, 1), 90),
        ((1, 0), (0, 0), (0.5, math.sqrt(3) / 2), 60),
        ((-1, 0), (0, 0), (5, 0), 180),
        ((1, 1), (0, 0), (3, 3), 0),
        ((101, 200), (100, 200), (100, 900), 90),
    ],
)
def test_known_angles(a: pose.Point, b: pose.Point, c: pose.Point, expected: float) -> None:
    assert joint_angle(a, b, c) == pytest.approx(expected, abs=1e-5)


def test_straight_lines_survive_rounding() -> None:
    for i in range(1, 2000):
        far = (0.1 * i, 0.3 * i)
        assert joint_angle((0.1, 0.3), (0, 0), far) == pytest.approx(0, abs=1e-5)


@pytest.mark.parametrize("bad", [(2.0, 2.0), (math.nan, 0.0), (math.inf, 0.0)], ids=str)
def test_impossible_angles_are_missing(bad: pose.Point) -> None:
    assert joint_angle(bad, (2, 2), (3, 3)) is None


@pytest.mark.parametrize(
    "mark",
    [
        Landmark(0.5, 0.5, 0.49),
        Landmark(0.5, 0.5, math.nan),
        Landmark(math.nan, 0.5, 1),
        Landmark(1.01, 0.5, 1),
        None,
    ],
    ids=str,
)
def test_untrusted_landmarks_have_no_position(mark: Landmark | None) -> None:
    frame = PoseFrame(0, 100, 100, {} if mark is None else {pose.LEFT_KNEE: mark})
    assert frame.point(pose.LEFT_KNEE, 0.5) is None


@pytest.mark.parametrize("size", [(1280, 720), (720, 1280), (500, 500)], ids=str)
def test_picture_shape_does_not_change_the_bend(size: tuple[int, int]) -> None:
    bend, duration = plies(1, depth=70, hold_ms=500)
    [plie] = analyse_plie(film(bend, times(duration), size=size)).repetitions
    assert plie.max_bend_deg == pytest.approx(70, abs=0.01)


# --- Counting


@pytest.mark.parametrize("fps", [10, 15, 30, 60])
@pytest.mark.parametrize("move_ms", [500, 1000, 3000])
def test_counts_at_any_speed_and_frame_rate(fps: float, move_ms: float) -> None:
    bend, duration = plies(4, move_ms=move_ms)
    result = analyse_plie(film(bend, times(duration, fps), noise_px=2))
    assert result.problem is None
    assert result.legs is Legs.BOTH
    assert len(result.repetitions) == 4


def test_counts_with_uneven_frame_times() -> None:
    bend, duration = plies(3)
    gaps = np.random.default_rng(2).uniform(15, 120, 1000)
    at = [float(t) for t in np.cumsum(gaps) if t < duration]
    assert len(analyse_plie(film(bend, at, noise_px=2)).repetitions) == 3


def test_deep_and_shallow_plies_both_count() -> None:
    small, middle = plies(1, depth=35)
    large, duration = plies(1, depth=120)
    result = analyse_plie(
        film(lambda t: small(t) if t < middle else large(t - middle), times(middle + duration))
    )
    assert [r.max_bend_deg for r in result.repetitions] == pytest.approx([35, 120], abs=2)


# --- Phases


def test_phases_cover_the_recording_and_match_the_movement() -> None:
    # Rest 600, down 1000, hold 800, up 1000, rest 600.
    bend, duration = plies(1, hold_ms=800)
    result = analyse_plie(film(bend, times(duration)))
    assert [p.state for p in result.phases] == [
        State.READY,
        State.DESCENDING,
        State.BOTTOM,
        State.ASCENDING,
        State.READY,
    ]
    for before, after in pairwise(result.phases):
        assert before.end_ms == after.start_ms
    assert (result.phases[0].start_ms, result.phases[-1].end_ms) == (0, times(duration)[-1])

    [plie] = result.repetitions
    # Sinking starts and ends slowly. The first and last 5 degrees of 54 take
    # 197 ms each and belong to standing and to the bottom.
    edge = 1000 * math.acos(1 - 2 * 5 / 54) / math.pi
    assert plie.descending.start_ms == pytest.approx(600 + edge, abs=40)
    assert plie.bottom.start_ms == pytest.approx(1600 - edge, abs=40)
    assert plie.bottom.end_ms == pytest.approx(2400 + edge, abs=40)
    assert plie.ascending.end_ms == pytest.approx(3400 - edge, abs=40)
    assert plie.confidence == 0.9
    assert result.standing_bend_deg == pytest.approx(6, abs=0.01)


def test_swaying_is_standing() -> None:
    result = analyse_plie(film(lambda t: 8 + 4 * math.sin(t / 300), times(5000)))
    assert result.repetitions == ()
    assert result.problem is None
    # Unknown until steady, and then the sway does not interrupt standing.
    assert [p.state for p in result.phases[:2]] == [State.UNKNOWN, State.READY]
    assert result.phases[1].end_ms - result.phases[1].start_ms > 3000


# --- Refusing


def nothing_measured(result: PlieAnalysis, problem: Problem) -> bool:
    return (
        result.problem is problem
        and result.repetitions == ()
        and result.phases == ()
        and result.standing_bend_deg is None
    )


def test_no_dancer_gives_no_measurements() -> None:
    empty = [PoseFrame(t, 1280, 720, {}) for t in times(3000)]
    assert nothing_measured(analyse_plie(empty), Problem.LEGS_NOT_VISIBLE)
    assert nothing_measured(analyse_plie([]), Problem.LEGS_NOT_VISIBLE)
    # What v1 did: missing landmarks stored as zeros, which scored 100.
    zeros = {i: Landmark(0, 0, 1) for i in ALL_LEGS}
    v1 = [PoseFrame(t, 1280, 720, zeros) for t in times(3000)]
    assert nothing_measured(analyse_plie(v1), Problem.LEGS_NOT_VISIBLE)


def test_too_few_frames_to_follow_movement() -> None:
    bend, duration = plies(2)
    result = analyse_plie(film(bend, times(duration, fps=3)))
    assert nothing_measured(result, Problem.TRACKING_TOO_BROKEN)


def test_sitting_is_not_standing() -> None:
    result = analyse_plie(film(lambda t: 90 + 25 * math.sin(t / 300), times(5000)))
    assert nothing_measured(result, Problem.NO_STANDING_POSITION)


def test_times_must_increase() -> None:
    frames = film(lambda _: 5, [0, 33, 33])
    with pytest.raises(ValueError, match="increase"):
        analyse_plie(frames)


def test_one_hidden_leg_uses_the_other() -> None:
    bend, duration = plies(2)
    frames = [without(f, pose.LEFT_KNEE) for f in film(bend, times(duration))]
    result = analyse_plie(frames)
    assert (result.legs, len(result.repetitions)) == (Legs.RIGHT, 2)


def test_short_dropout_is_bridged_and_a_long_one_is_not() -> None:
    bend, duration = plies(3)  # each cycle is 2600 ms; the second bottom is at 4200 ms
    frames = film(bend, times(duration))
    for gap, expected in ((150, 3), (500, 2)):
        lost = [
            without(f, *ALL_LEGS) if abs(f.timestamp_ms - 4000) < gap / 2 else f for f in frames
        ]
        result = analyse_plie(lost)
        assert len(result.repetitions) == expected
        at_gap = next(p for p in result.phases if p.start_ms <= 4000 < p.end_ms)
        assert (at_gap.state is State.UNKNOWN) == (expected == 2)


def test_plies_cut_off_by_the_recording_are_not_counted() -> None:
    bend, _ = plies(3)
    # Starts at the first bottom (1600 ms) and stops at the third (6800 ms).
    result = analyse_plie(film(lambda t: bend(t + 1600), times(5200)))
    assert len(result.repetitions) == 1
    assert (result.phases[0].state, result.phases[-1].state) == (State.UNKNOWN, State.UNKNOWN)


def test_half_rising_and_sinking_again_is_unknown() -> None:
    def bend(t: float) -> float:
        points = [0, 600, 1600, 2300, 3000, 4000, 4600]
        return float(np.interp(t, points, [5, 5, 70, 35, 70, 5, 5]))

    result = analyse_plie(film(bend, times(4600)))
    assert result.repetitions == ()
    assert [p.state for p in result.phases] == [State.READY, State.UNKNOWN, State.READY]


def test_walking_into_place_is_not_a_plie() -> None:
    def leg(offset: float) -> Bend:
        return lambda t: 5 + 55 * max(0.0, math.sin(2 * math.pi * (t + offset) / 1100))

    walk = 3300
    bend, duration = plies(2)
    left, right = leg(0), leg(550)
    frames = film(
        lambda t: left(t) if t < walk else bend(t - walk),
        times(walk + duration),
        right=lambda t: right(t) if t < walk else bend(t - walk),
        noise_px=1,
    )
    result = analyse_plie(frames)
    assert len(result.repetitions) == 2
    assert result.repetitions[0].descending.start_ms > walk


def test_a_short_tracking_error_is_not_a_plie() -> None:
    result = analyse_plie(film(lambda t: 90 if 2000 <= t < 2300 else 5, times(4000)))
    assert result.repetitions == ()


def test_single_bad_frames_do_not_break_a_plie() -> None:
    bend, duration = plies(2)
    at = times(duration)
    wrong = set(at[10::15])  # two frames a second jump to a straight leg
    result = analyse_plie(film(lambda t: 0 if t in wrong else bend(t), at))
    assert [r.max_bend_deg for r in result.repetitions] == pytest.approx([60, 60], abs=2)


def test_bending_one_leg_is_not_a_plie() -> None:
    bend, duration = plies(1)
    result = analyse_plie(film(bend, times(duration), right=lambda _: 6))
    assert result.repetitions == ()
    assert [p.state for p in result.phases] == [State.READY, State.UNKNOWN, State.READY]


def moved(frames: list[PoseFrame], change: Callable[..., Point]) -> list[PoseFrame]:
    """Changes where each landmark is, from its number, its place and the time."""
    return [
        PoseFrame(
            f.timestamp_ms,
            f.width,
            f.height,
            {
                i: Landmark(*change(i, m.x, m.y, f.timestamp_ms), m.visibility)
                for i, m in f.landmarks.items()
            },
        )
        for f in frames
    ]


@pytest.mark.parametrize("shown", [1, 0.7, 0.3, 0])
def test_depth_does_not_depend_on_which_way_the_knee_points(shown: float) -> None:
    # One knee points more and more at the camera, until it only looks shorter.
    bend, duration = plies(2, depth=80)
    frames = moved(
        film(bend, times(duration), noise_px=1),
        lambda i, x, y, _: (0.5 + (x - 0.5) * shown if i == pose.LEFT_KNEE else x, y),
    )
    result = analyse_plie(frames)
    assert result.legs is Legs.BOTH
    assert [r.max_bend_deg for r in result.repetitions] == pytest.approx([80, 80], abs=3)


def test_one_visible_leg_that_is_lifted_is_not_a_plie() -> None:
    # The knee bends just as much, but the foot comes up and the hips stay.
    bend, duration = plies(2, depth=90)
    down = film(bend, times(duration))
    start = down[0].landmarks[pose.LEFT_HIP].y
    lifted = [
        moved([f], lambda _i, x, y, _t, by=start - f.landmarks[pose.LEFT_HIP].y: (x, y + by))[0]
        for f in down
    ]
    side = [without(f, pose.RIGHT_KNEE) for f in lifted]
    assert analyse_plie(side).legs is Legs.LEFT
    assert analyse_plie(side).repetitions == ()
    assert len(analyse_plie([without(f, pose.RIGHT_KNEE) for f in down]).repetitions) == 2


@pytest.mark.parametrize(
    ("depth", "share"),
    [(100, 0.35), (30, 0.5)],
    ids=["one leg bends much more", "too shallow on average"],
)
def test_two_uneven_legs_are_not_a_plie(depth: float, share: float) -> None:
    bend, duration = plies(1, depth=depth)
    result = analyse_plie(
        film(bend, times(duration), right=lambda t: 6 + (bend(t) - 6) * share, noise_px=0.2)
    )
    assert result.legs is Legs.BOTH
    assert result.repetitions == ()


def test_a_foot_that_goes_away_is_not_a_plie() -> None:
    # A tendu on bent legs lowers the hips and bends both knees.
    bend, duration = plies(1, depth=90)
    frames = moved(
        film(bend, times(duration)),
        lambda i, x, y, t: (x + (bend(t) - 6) / 84 * 0.07 * (i == pose.LEFT_ANKLE), y),
    )
    assert analyse_plie(frames).repetitions == ()


def test_a_very_small_bend_is_not_counted() -> None:
    bend, duration = plies(1, depth=22)  # 16 degrees more than standing
    result = analyse_plie(film(bend, times(duration)))
    assert result.repetitions == ()
    assert [p.state for p in result.phases] == [State.READY, State.UNKNOWN, State.READY]


def test_shared_movements_still_have_these_answers() -> None:
    """The browser's tests read the same file, so both must agree with it."""
    path = Path(__file__).parents[3] / "shared/test_fixtures/plie.json"
    fixture = json.loads(path.read_text())
    assert fixture["settings"] == asdict(PlieSettings()), "Run `make fixtures`"
    assert len(fixture["cases"]) == 12
    for case in fixture["cases"]:
        frames = [
            PoseFrame(
                ms, case["width"], case["height"], {int(i): Landmark(*m) for i, m in marks.items()}
            )
            for ms, marks in case["frames"]
        ]
        result = json.loads(json.dumps(answer(analyse_plie(frames))))
        repetitions = result.pop("repetitions")
        expected = dict(case["answer"])
        for mine, theirs in zip(repetitions, expected.pop("repetitions"), strict=True):
            assert mine == pytest.approx(theirs, abs=1e-6), case["name"]
        standing, wanted = result.pop("standing_bend_deg"), expected.pop("standing_bend_deg")
        assert standing == (wanted if wanted is None else pytest.approx(wanted, abs=1e-6))
        assert result == expected, case["name"]
