import json
from pathlib import Path
from typing import Any

import pytest

from scripts import accuracy
from scripts.accuracy import SheetError

VIDEOS = "file,dancer,camera,conditions,plies\n"
PLIES = "file,plie,start_s,deepest_s,end_s,knee_bend_deg\n"


def write(folder: Path, videos: str, plies: str = "", files: tuple[str, ...] = ("a.mp4",)) -> Path:
    accuracy.prepare(folder)
    (folder / "videos.csv").write_text(VIDEOS + videos, encoding="utf-8")
    (folder / "plies.csv").write_text(PLIES + plies, encoding="utf-8")
    for name in files:
        (folder / "videos" / name).write_bytes(b"1234")
    return folder


def app(start: float, end: float, bend: float = 60) -> dict[str, float]:
    return {"startMs": start * 1000, "endMs": end * 1000, "maxBendDeg": bend}


def measure(folder: Path, **videos: dict[str, Any]) -> dict[str, Any]:
    empty: dict[str, Any] = {"size_bytes": 4, "problem": None, "repetitions": []}
    empty |= {"longest_gap_ms": 70, "lost_ms": 0}
    measured = {
        "measured_at": "2026-12-25 10:00 UTC",
        "engine_version": "1",
        "model_version": "model",
        "browser": "Chrome",
        "videos": [{"file": f"{name}.mp4", **empty, **video} for name, video in videos.items()],
    }
    (folder / "measured.json").write_text(json.dumps(measured), encoding="utf-8")
    return measured


def results(folder: Path, **videos: dict[str, Any]) -> list[accuracy.Result]:
    return accuracy.compare(accuracy.check(folder), measure(folder, **videos), folder)


def test_first_run_creates_sheets_and_later_runs_keep_them(tmp_path: Path) -> None:
    folder = tmp_path / "new"
    with pytest.raises(SheetError, match="Created"):
        accuracy.main("check", folder)
    write(folder, "a.mp4,A,front,,2\n")
    accuracy.main("check", folder)
    assert "a.mp4" in (folder / "videos.csv").read_text(encoding="utf-8")


def test_sheets_from_excel_and_macos_names_are_read(tmp_path: Path) -> None:
    write(tmp_path, "", files=("plie\u0301.MOV",))  # e and a separate accent
    sheet = VIDEOS + "pli\u00e9.MOV, A ,Front,,2\r\n,,,,\r\n"
    (tmp_path / "videos.csv").write_text(sheet, encoding="utf-8-sig")
    [video] = accuracy.check(tmp_path)
    assert (video.dancer, video.camera, video.count) == ("A", "front", 2)


@pytest.mark.parametrize(
    ("videos", "plies", "problem"),
    [
        ("", "", "count its pliés by hand first"),
        ("a.mp4,A,front,,\n", "", "count the pliés by hand first"),
        ("a.mp4,A,front,,-1\n", "", "count the pliés by hand first"),
        ("a.mp4,A,above,,1\n", "", "camera must be"),
        ("a.mp4,,front,,1\n", "", "give the dancer a code"),
        ("a.mp4,A,front,dark, hall,1\n", "", "too many commas"),
        ("a.mp4,A,front,,1\na.mp4,A,front,,1\n", "", "used twice"),
        ("a.mp4,A,front,,1\nb.mp4,A,front,,1\n", "", "b.mp4: not in the videos folder"),
        ("a.mp4,A,front,,2\n", "a.mp4,1,,1,,\n", "Describe all of them, or none"),
        ("a.mp4,A,front,,1\n", "b.mp4,1,,1,,\n", "not in videos.csv"),
        ("a.mp4,A,front,,1\n", "a.mp4,1,,,,\n", "deepest_s is needed"),
        ("a.mp4,A,front,,1\n", "a.mp4,2,,1,,\n", "number the pliés"),
        ("a.mp4,A,front,,1\n", "a.mp4,1,2,1,3,\n", "start, deepest, end"),
        ("a.mp4,A,front,,1\n", "a.mp4,1,,1,,200\n", "from 0 to 180"),
        ("a.mp4,A,front,,1\n", "a.mp4,1,,nan,,\n", "times are seconds"),
        ("a.mp4,A,front,,2\n", "a.mp4,1,,3,,\na.mp4,2,,1,,\n", "later than the one before"),
    ],
)
def test_incomplete_sheets_are_explained(
    tmp_path: Path, videos: str, plies: str, problem: str
) -> None:
    write(tmp_path, videos, plies)
    with pytest.raises(SheetError, match=problem):
        accuracy.check(tmp_path)


def test_a_missed_and_an_invented_plie_do_not_cancel_out(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,2\n", "a.mp4,1,,2,,\na.mp4,2,,6,,\n")
    [result] = results(tmp_path, a={"repetitions": [app(1, 3), app(8, 10)]})
    assert (result.missed, result.extra, result.right) == (1, 1, False)


def test_two_plies_joined_into_one_count_as_one_missed(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,2\n", "a.mp4,1,,2,,60\na.mp4,2,,5,,90\n")
    [result] = results(tmp_path, a={"repetitions": [app(1, 8, 88)]})
    assert (result.missed, result.extra) == (1, 0)
    assert result.bend_errors == [-2]  # the one nearest the middle


def test_touching_plies_are_not_paired_twice(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,1\n", "a.mp4,1,,3,,\n")
    [result] = results(tmp_path, a={"repetitions": [app(1, 3), app(3, 5)]})
    assert (result.missed, result.extra) == (0, 1)


def test_a_replaced_video_must_be_measured_again(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,1\n")
    with pytest.raises(SheetError, match="changed since measuring"):
        results(tmp_path, a={"size_bytes": 5})
    with pytest.raises(SheetError, match="changed since measuring"):
        results(tmp_path)


def test_report(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    write(
        tmp_path,
        "a.mp4,A,front,,3\nb.mp4,B,side,skirt,2\nc.mp4,B,side,,4\nd.mp4,A,front,walking,0\n",
        "a.mp4,1,1.2,2,3,50\na.mp4,2,4,5,6,60\na.mp4,3,7,8,9,70\n",
        files=("a.mp4", "b.mp4", "c.mp4", "d.mp4"),
    )
    measure(
        tmp_path,
        a={"repetitions": [app(1, 3, 55), app(4, 6, 65), app(7, 9.5, 85)]},
        b={"repetitions": [app(1, 3)], "lost_ms": 1700, "longest_gap_ms": 700},
        c={"problem": "legs_not_visible"},
        d={"repetitions": [app(1, 2)]},
    )
    accuracy.main("report", tmp_path)
    report = (tmp_path / "report.md").read_text(encoding="utf-8")
    assert report in capsys.readouterr().out
    for line in (
        "**4 videos of 2 dancers, with 9 pliés counted by hand.**",
        "measured 3 of 4 videos and refused 1. The refused ones held 4 pliés",
        "right in 1 of 3 measured videos",
        "Of 5 pliés it missed 1. It counted 1 that were not there.",
        "Without times in plies.csv: 1 video.",
        "In 1 measured video without pliés, it found 1.",
        "bend: usually 5° apart, at most 15° (3 compared); the app's are typically 5° higher.",
        "(3 or more pliés): usually 0° apart, at most 10° (3 compared).",
        "Start: usually 0.0 s apart, at most 0.2 s (3 compared).",
        "End: usually 0.0 s apart, at most 0.5 s (3 compared).",
        "| front | 2 | 0 | 1 of 2 | 0 | 1 | 5° |",
        "| side | 2 | 1 | 0 of 1 | 1 | 0 | - |",
        "| c.mp4 | B | side |  | 4 | refused | - | - | legs not visible |",
        "| b.mp4 | B | side | skirt | 2 | 1 | 1 | 0 | 1.7 s not recognized; skipped 0.7 s",
    ):
        assert line in report


def test_one_dancer_and_nothing_measured_are_said_plainly(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,1\n")
    measured = measure(tmp_path, a={"problem": "legs_not_visible"})
    report = accuracy.render(
        accuracy.compare(accuracy.check(tmp_path), measured, tmp_path), measured
    )
    assert "1 video of 1 dancer," in report
    assert "describe that dancer only" in report
    assert "false counts are barely tested" in report
    assert "Deepest knee bend: not measured by hand." in report


def test_refusing_is_never_the_right_count(tmp_path: Path) -> None:
    write(tmp_path, "a.mp4,A,front,,0\n")
    [result] = results(tmp_path, a={"problem": "legs_not_visible"})
    assert not result.right
