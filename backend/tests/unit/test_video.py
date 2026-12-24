import os
import subprocess
import time
from pathlib import Path

import pytest

from app.core.errors import ApiError
from app.core.storage import LocalStorage
from app.core.video import inspect_video
from tests.videos import make_video

MP4 = make_video()


def refusal(tmp_path: Path, content: bytes, content_type: str = "video/mp4") -> str:
    file = tmp_path / "upload"
    file.write_bytes(content)
    with pytest.raises(ApiError) as caught:
        inspect_video(file, content_type, max_seconds=3)
    return caught.value.code


def test_real_videos_are_measured_from_their_content(tmp_path: Path) -> None:
    file = tmp_path / "upload"
    for container in ("mp4", "webm"):
        file.write_bytes(make_video(2, container))
        info = inspect_video(file, f"video/{container}", max_seconds=3)
        assert (info.width, info.height) == (64, 64)
        assert info.duration_ms == pytest.approx(2000, abs=110)


@pytest.mark.parametrize(
    "content",
    [
        b"",
        b"x" * 5000,
        b"<html><script>alert(1)</script></html>",
        MP4[:40],
        MP4[:8] + b"\0" * 5000,
        b"\x1a\x45\xdf\xa3" + b"\0" * 5000,
    ],
    ids=["empty", "text", "html", "cut off", "fake mp4", "fake webm"],
)
def test_files_that_are_not_videos_are_refused(tmp_path: Path, content: bytes) -> None:
    for content_type in ("video/mp4", "video/webm"):
        assert refusal(tmp_path, content, content_type) == "UNSUPPORTED_VIDEO"


def test_declared_type_must_match_the_content(tmp_path: Path) -> None:
    assert refusal(tmp_path, MP4, "video/webm") == "UNSUPPORTED_VIDEO"


def test_long_and_oversized_videos_are_refused(tmp_path: Path) -> None:
    assert refusal(tmp_path, make_video(6)) == "VIDEO_TOO_LONG"
    assert refusal(tmp_path, make_video(0.2, width=4112)) == "UNSUPPORTED_VIDEO"


@pytest.mark.parametrize("failure", ["crash", "timeout"])
def test_a_broken_check_is_not_blamed_on_the_video(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failure: str
) -> None:
    def broken(command: list[str], **_: object) -> subprocess.CompletedProcess[bytes]:
        if failure == "timeout":
            raise subprocess.TimeoutExpired(command, 1)
        return subprocess.CompletedProcess(command, -11, b"", b"")

    monkeypatch.setattr(subprocess, "run", broken)
    assert refusal(tmp_path, MP4) == "VIDEO_CHECK_FAILED"


def test_storage_accepts_only_its_own_names(tmp_path: Path) -> None:
    storage = LocalStorage(tmp_path)
    for key in ("../secret", "/etc/passwd", "", "A" * 32, "a" * 32 + "\n"):
        with pytest.raises(ValueError, match="invalid storage key"):
            storage.path(key)


def test_old_unfinished_uploads_are_removed_at_startup(tmp_path: Path) -> None:
    old, recent = tmp_path / "old.part", tmp_path / "recent.part"
    video = tmp_path / LocalStorage.new_key()
    for file in (old, recent, video):
        file.touch()
    os.utime(old, (0, time.time() - 7200))
    os.utime(video, (0, time.time() - 7200))
    LocalStorage(tmp_path)
    assert sorted(tmp_path.iterdir()) == sorted([recent, video])
