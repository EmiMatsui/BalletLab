"""Body positions found in one video frame, numbered as in MediaPipe Pose."""

import math
from collections.abc import Mapping
from dataclasses import dataclass

LEFT_HIP, RIGHT_HIP = 23, 24
LEFT_KNEE, RIGHT_KNEE = 25, 26
LEFT_ANKLE, RIGHT_ANKLE = 27, 28

Point = tuple[float, float]


@dataclass(frozen=True, slots=True)
class Landmark:
    """x and y run from 0 to 1 across the picture. Visibility also runs from 0 to 1."""

    x: float
    y: float
    visibility: float


@dataclass(frozen=True, slots=True)
class PoseFrame:
    """A landmark that was not found is absent. It is never a zero."""

    timestamp_ms: float
    width: int
    height: int
    landmarks: Mapping[int, Landmark]

    def point(self, landmark_id: int, min_visibility: float) -> Point | None:
        """The position in pixels, or None if it cannot be trusted.

        Pixels matter: x is a share of the width and y a share of the height, so
        angles between the raw numbers are wrong unless the picture is square.
        """
        mark = self.landmarks.get(landmark_id)
        if mark is None or not mark.visibility >= min_visibility:  # also refuses NaN
            return None
        # Outside the picture the model is guessing. NaN fails this test too.
        if not (0 <= mark.x <= 1 and 0 <= mark.y <= 1):
            return None
        return mark.x * self.width, mark.y * self.height


def joint_angle(a: Point, b: Point, c: Point) -> float | None:
    """The angle at b in degrees, from 0 to 180. None if two points coincide."""
    ab = (a[0] - b[0], a[1] - b[1])
    cb = (c[0] - b[0], c[1] - b[1])
    lengths = math.hypot(*ab) * math.hypot(*cb)
    if not lengths > 1e-9 or not math.isfinite(lengths):
        return None
    cosine = (ab[0] * cb[0] + ab[1] * cb[1]) / lengths
    # Rounding can give 1.0000000000000002, for which acos is undefined.
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine))))
