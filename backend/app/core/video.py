"""Decide whether an uploaded file really is a short, playable video.

A video parser is a large piece of C code reading a stranger's file. It runs
in a separate process with a time limit, a memory limit and no access to this
process's secrets, so a hostile file can only break that process.
"""

import json
import logging
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.core.errors import ApiError
from app.core.video_probe import EXIT_BAD_FILE

logger = logging.getLogger(__name__)

ContentType = Literal["video/mp4", "video/quicktime", "video/webm"]
BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROBE_TIMEOUT_S = 20
MAX_SIDE_PX = 4096
# Recorders overshoot their limit slightly, so allow a little more than we advertise.
DURATION_TOLERANCE_MS = 2000


@dataclass(frozen=True)
class VideoInfo:
    duration_ms: int
    width: int
    height: int


def _refuse(message: str) -> ApiError:
    return ApiError(422, "UNSUPPORTED_VIDEO", message)


def _check_failed(reason: str) -> ApiError:
    """The check broke, which says nothing about the video. It is still not kept."""
    logger.error("video_check_failed", extra={"error_type": reason})
    return ApiError(
        503, "VIDEO_CHECK_FAILED", "The video could not be checked right now.", retryable=True
    )


def container_format(path: Path) -> Literal["mov", "matroska"] | None:
    """Look at the file's first bytes. Its name and declared type prove nothing."""
    with path.open("rb") as file:
        head = file.read(12)
    if head[4:8] == b"ftyp":
        return "mov"  # MP4 and QuickTime share this format
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "matroska"  # WebM
    return None


def inspect_video(path: Path, content_type: str, max_seconds: int) -> VideoInfo:
    actual = container_format(path)
    if actual != ("matroska" if content_type == "video/webm" else "mov"):
        raise _refuse("This file is not an MP4, MOV or WebM video.")
    try:
        result = subprocess.run(  # noqa: S603 - fixed command, no shell
            [sys.executable, "-m", "app.core.video_probe", str(path), actual],
            cwd=BACKEND_ROOT,
            env={},
            capture_output=True,
            timeout=PROBE_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise _check_failed("timeout") from exc
    if result.returncode == EXIT_BAD_FILE:
        raise _refuse("This video could not be read. It may be damaged.")
    if result.returncode != 0:
        # The last line names the error; it never contains anything from the video.
        reason = result.stderr.decode(errors="replace").strip().splitlines()[-1:] or ["no output"]
        raise _check_failed(f"exit {result.returncode}: {reason[0][:200]}")
    info = VideoInfo(**json.loads(result.stdout))
    if max(info.width, info.height) > MAX_SIDE_PX:
        raise _refuse(f"The picture is larger than {MAX_SIDE_PX} pixels.")
    if not 0 < info.duration_ms <= max_seconds * 1000 + DURATION_TOLERANCE_MS:
        raise ApiError(422, "VIDEO_TOO_LONG", f"Videos can be up to {max_seconds} seconds long.")
    return info
