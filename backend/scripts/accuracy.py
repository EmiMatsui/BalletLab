"""Compare the app's plié measurements with counts and measurements made by hand.

    python -m scripts.accuracy check  FOLDER   are the hand-written sheets complete?
    python -m scripts.accuracy report FOLDER   compare them with FOLDER/measured.json

`make accuracy` runs both, and measures the videos in between. How to film and fill
in the sheets is in docs/accuracy-check.md. The folder is private and ignored by Git.
"""

import csv
import json
import sys
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from statistics import median
from typing import Any
from unicodedata import normalize

VIDEO_TYPES = {".mp4", ".mov", ".m4v", ".webm"}  # the same as in measure-videos.mjs
CAMERAS = ("front", "diagonal", "side")
VIDEO_COLUMNS = ["file", "dancer", "camera", "conditions", "plies"]
PLIE_COLUMNS = ["file", "plie", "start_s", "deepest_s", "end_s", "knee_bend_deg"]
# The plié calculations refuse to follow movement across a longer gap.
MAX_GAP_MS = 250


class SheetError(Exception):
    """Every problem in the sheets, one per line."""


@dataclass(frozen=True)
class HandPlie:
    deepest_s: float
    start_s: float | None = None
    end_s: float | None = None
    bend: float | None = None


@dataclass
class HandVideo:
    file: str
    dancer: str
    camera: str
    conditions: str
    count: int
    plies: list[HandPlie] = field(default_factory=list)  # empty if only counted


@dataclass(frozen=True)
class AppPlie:
    start_s: float
    end_s: float
    bend: float


@dataclass(frozen=True)
class Result:
    """What the app said about one video."""

    hand: HandVideo
    refused: str | None  # why nothing was measured
    plies: list[AppPlie]
    pairs: list[tuple[HandPlie, AppPlie]]
    gap_ms: float
    lost_ms: float

    @property
    def missed(self) -> int:
        """If pliés were only counted, a missed one and an invented one cancel out."""
        if self.hand.plies:
            return self.hand.count - len(self.pairs)
        return max(0, self.hand.count - len(self.plies))

    @property
    def extra(self) -> int:
        if self.hand.plies:
            return len(self.plies) - len(self.pairs)
        return max(0, len(self.plies) - self.hand.count)

    @property
    def right(self) -> bool:
        return self.refused is None and self.missed == 0 and self.extra == 0

    @property
    def bend_errors(self) -> list[float]:
        return [app.bend - hand.bend for hand, app in self.pairs if hand.bend is not None]


def same_name(name: str) -> str:
    """macOS can store é in two ways that look the same."""
    return normalize("NFC", name.strip())


def video_files(folder: Path) -> dict[str, Path]:
    return {
        same_name(path.name): path
        for path in sorted((folder / "videos").glob("*"))
        if path.suffix.lower() in VIDEO_TYPES and not path.name.startswith(".")
    }


def prepare(folder: Path) -> bool:
    """Create what is missing, and never touch what is there. True if anything was."""
    (folder / "videos").mkdir(parents=True, exist_ok=True)
    created = False
    for name, columns in (("videos.csv", VIDEO_COLUMNS), ("plies.csv", PLIE_COLUMNS)):
        if not (folder / name).exists():
            (folder / name).write_text(",".join(columns) + "\n", encoding="utf-8")
            created = True
    return created


def read_rows(path: Path, columns: list[str]) -> list[tuple[str, dict[str, str]]]:
    try:
        with path.open(encoding="utf-8-sig", newline="") as file:  # Excel adds a BOM
            reader = csv.DictReader(file)
            if [name.strip() for name in reader.fieldnames or []] != columns:
                raise SheetError(f"{path.name}: the first line must be {','.join(columns)}")
            reader.fieldnames = columns
            rows = []
            for row in reader:
                if None in row:
                    raise SheetError(f"{path.name} line {reader.line_num}: too many commas")
                clean = {name: (row[name] or "").strip() for name in columns}
                if any(clean.values()):
                    rows.append((f"{path.name} line {reader.line_num}", clean))
            return rows
    except UnicodeDecodeError as error:
        raise SheetError(f"{path.name}: save it as CSV UTF-8") from error


def number(text: str, highest: float) -> float | None:
    """None if empty. Raises ValueError if it is not a sensible number."""
    if not text:
        return None
    value = float(text)
    if not 0 <= value <= highest:  # also refuses NaN
        raise ValueError(text)
    return value


def read_sheets(folder: Path) -> list[HandVideo]:
    problems: list[str] = []
    videos: dict[str, HandVideo] = {}
    for where, row in read_rows(folder / "videos.csv", VIDEO_COLUMNS):
        name, camera = same_name(row["file"]), row["camera"].lower()
        if not name or name in videos:
            problems.append(f"{where}: the file name is missing or used twice")
            continue
        if not row["dancer"]:
            problems.append(f"{where}: give the dancer a code, such as A")
        if camera not in CAMERAS:
            problems.append(f"{where}: camera must be {', '.join(CAMERAS)}")
        if not (row["plies"].isascii() and row["plies"].isdigit()):
            problems.append(f"{where}: count the pliés by hand first (0 is allowed)")
            continue
        videos[name] = HandVideo(name, row["dancer"], camera, row["conditions"], int(row["plies"]))

    for where, row in read_rows(folder / "plies.csv", PLIE_COLUMNS):
        video = videos.get(same_name(row["file"]))
        if not video:
            problems.append(f"{where}: {row['file'] or 'the file'} is not in videos.csv")
            continue
        try:
            start, deepest, end = (
                number(row[name], 3600) for name in ("start_s", "deepest_s", "end_s")
            )
            bend = number(row["knee_bend_deg"], 180)
        except ValueError:
            problems.append(f"{where}: times are seconds, and a bend is from 0 to 180")
            continue
        if deepest is None:
            problems.append(f"{where}: deepest_s is needed")
            continue
        if (start is not None and start >= deepest) or (end is not None and end <= deepest):
            problems.append(f"{where}: the times must go start, deepest, end")
        if row["plie"] != str(len(video.plies) + 1):
            problems.append(f"{where}: number the pliés of each video 1, 2, 3…")
        if video.plies and deepest <= video.plies[-1].deepest_s:
            problems.append(f"{where}: this plié must be later than the one before")
        video.plies.append(HandPlie(deepest, start, end, bend))

    for video in videos.values():
        if video.plies and len(video.plies) != video.count:
            problems.append(
                f"{video.file}: videos.csv says {video.count} pliés, plies.csv has "
                f"{len(video.plies)}. Describe all of them, or none."
            )
    if problems:
        raise SheetError("\n".join(problems))
    return list(videos.values())


def check(folder: Path) -> list[HandVideo]:
    hands = read_sheets(folder)
    listed, present = {hand.file for hand in hands}, set(video_files(folder))
    problems = [f"{name}: not in the videos folder" for name in sorted(listed - present)]
    problems += [
        f"{name}: count its pliés by hand first, then add it to videos.csv"
        for name in sorted(present - listed)
    ]
    if problems:
        raise SheetError("\n".join(problems))
    return hands


def match(hand: list[HandPlie], app: list[AppPlie]) -> list[tuple[HandPlie, AppPlie]]:
    """Pair each plié of the app with the one by hand whose lowest moment is inside it.

    If the app joined two pliés into one, only the one nearest its middle is paired,
    so the other counts as missed.
    """
    pairs = []
    for plie in app:
        middle = (plie.start_s + plie.end_s) / 2
        inside = [one for one in hand if plie.start_s <= one.deepest_s < plie.end_s]
        if inside:
            pairs.append((min(inside, key=lambda one: abs(one.deepest_s - middle)), plie))
    return pairs


def compare(hands: list[HandVideo], measured: dict[str, Any], folder: Path) -> list[Result]:
    found = {same_name(video["file"]): video for video in measured["videos"]}
    files = video_files(folder)
    results = []
    for hand in hands:
        video = found.get(hand.file)
        if video is None or video["size_bytes"] != files[hand.file].stat().st_size:
            raise SheetError(f"{hand.file}: new or changed since measuring. Run `make accuracy`.")
        plies = [
            AppPlie(one["startMs"] / 1000, one["endMs"] / 1000, one["maxBendDeg"])
            for one in video["repetitions"]
        ]
        results.append(
            Result(
                hand=hand,
                refused=video["problem"],
                plies=plies,
                pairs=match(hand.plies, plies),
                gap_ms=video["longest_gap_ms"],
                lost_ms=video["lost_ms"],
            )
        )
    return results


def differences(errors: list[float], unit: str, digits: int) -> str:
    """Plain words for a list of app-minus-hand differences."""
    if not errors:
        return "not measured by hand"
    middle, lean = median(abs(e) for e in errors), median(errors)
    text = (
        f"usually {middle:.{digits}f}{unit} apart, at most "
        f"{max(abs(e) for e in errors):.{digits}f}{unit} ({len(errors)} compared)"
    )
    if round(abs(lean), digits):
        text += f"; the app's are typically {abs(lean):.{digits}f}{unit} "
        text += "higher" if lean > 0 else "lower"
    return text


def within_video(results: Iterable[Result]) -> list[float]:
    """Bend errors after removing what all pliés of a video share.

    Feedback compares a dancer's pliés with each other, so a constant error does
    not matter to it, and this one does.
    """
    left = []
    for result in results:
        errors = result.bend_errors
        if len(errors) >= 3:
            left += [error - median(errors) for error in errors]
    return left


def many(count: int, one: str) -> str:
    return f"{count} {one}" if count == 1 else f"{count} {one}s"


def table(head: list[str], rows: Iterable[list[str]]) -> list[str]:
    cells = [head, ["---"] * len(head), *rows]
    return ["| " + " | ".join(c.replace("|", "/") for c in row) + " |" for row in cells]


def render(results: list[Result], measured: dict[str, Any]) -> str:
    done = [r for r in results if r.refused is None]
    timed = [r for r in done if r.hand.plies]
    dancers = {r.hand.dancer for r in results}

    def total(value: Callable[[Result], int], among: list[Result]) -> int:
        return sum(value(r) for r in among)

    lines = [
        "# Accuracy check",
        "",
        f"Measured {measured['measured_at']} with plié calculations version "
        f"{measured['engine_version']} and {measured['model_version']}, in {measured['browser']}.",
        "",
        f"**{many(len(results), 'video')} of {many(len(dancers), 'dancer')}, "
        f"with {many(total(lambda r: r.hand.count, results), 'plié')} counted by hand.**",
        "",
        "## Counting",
        "",
        f"- The app measured {len(done)} of {len(results)} videos and refused "
        f"{len(results) - len(done)}. The refused ones held "
        f"{total(lambda r: r.hand.count, results) - total(lambda r: r.hand.count, done)} pliés, "
        "which are not in the numbers below.",
        f"- The count was right in {sum(r.right for r in done)} of {len(done)} measured videos.",
        f"- Of {total(lambda r: r.hand.count, done)} pliés it missed "
        f"{total(lambda r: r.missed, done)}. It counted {total(lambda r: r.extra, done)} "
        "that were not there.",
    ]
    only_counted = [r for r in done if r.hand.count and not r.hand.plies]
    if only_counted:
        lines.append(
            f"- Without times in plies.csv: {many(len(only_counted), 'video')}. There, a missed "
            "plié and an invented one would cancel out unnoticed."
        )
    without = [r for r in done if r.hand.count == 0]
    if without:
        lines.append(
            f"- In {many(len(without), 'measured video')} without pliés, it found "
            f"{total(lambda r: r.extra, without)}."
        )
    else:
        lines.append("- No measured video was without pliés, so false counts are barely tested.")

    pairs = [pair for r in timed for pair in r.pairs]
    starts = [app.start_s - hand.start_s for hand, app in pairs if hand.start_s is not None]
    ends = [app.end_s - hand.end_s for hand, app in pairs if hand.end_s is not None]
    bends = [error for r in timed for error in r.bend_errors]
    lines += [
        "",
        "## Measuring",
        "",
        "Only pliés that both you and the app found. “Higher” means deeper, or later.",
        "",
        f"- Deepest knee bend: {differences(bends, '°', 0)}.",
        "- The same, after removing the difference shared by a whole video (3 or more pliés): "
        f"{differences(within_video(timed), '°', 0)}. "
        "This is the one that matters for feedback, which compares your pliés with each other.",
        f"- Start: {differences(starts, ' s', 1)}.",
        f"- End: {differences(ends, ' s', 1)}.",
        "",
        "## By camera position",
        "",
    ]
    rows = []
    for camera in CAMERAS:
        group = [r for r in results if r.hand.camera == camera]
        ok = [r for r in group if r.refused is None]
        if group:
            errors = [abs(error) for r in ok for error in r.bend_errors]
            rows.append(
                [
                    camera,
                    str(len(group)),
                    str(len(group) - len(ok)),
                    f"{sum(r.right for r in ok)} of {len(ok)}",
                    str(total(lambda r: r.missed, ok)),
                    str(total(lambda r: r.extra, ok)),
                    f"{median(errors):.0f}°" if errors else "-",
                ]
            )
    head = [
        "Camera",
        "Videos",
        "Refused",
        "Count right",
        "Missed",
        "Extra",
        "Usual bend difference",
    ]
    lines += [*table(head, rows), "", "## Each video", ""]
    head = ["Video", "Dancer", "Camera", "Conditions", "By hand", "App", "Missed", "Extra", "Notes"]
    rows = []
    for r in results:
        notes = [r.refused.replace("_", " ")] if r.refused else []
        if r.lost_ms:
            notes.append(f"{r.lost_ms / 1000:.1f} s not recognized")
        if r.gap_ms > MAX_GAP_MS:
            notes.append(f"skipped {r.gap_ms / 1000:.1f} s, perhaps because the computer was busy")
        numbers = ["refused", "-", "-"]
        if r.refused is None:
            numbers = [str(len(r.plies)), str(r.missed), str(r.extra)]
        rows.append(
            [
                r.hand.file,
                r.hand.dancer,
                r.hand.camera,
                r.hand.conditions,
                str(r.hand.count),
                *numbers,
                "; ".join(notes),
            ]
        )
    lines += [
        *table(head, rows),
        "",
        "## What this does not show",
        "",
        "- Results for these dancers, places and cameras may not hold for others."
        + (" With one dancer, they describe that dancer only." if len(dancers) == 1 else ""),
        "- The app estimates the real bend, and a protractor measures the one in the picture. They "
        "are the same only where the knees open sideways. Measuring by hand is not exact either.",
        "- Finished videos were checked, not the live coach.",
        "- It does not show that the feedback is good ballet advice. A teacher must judge that.",
        "",
    ]
    return "\n".join(lines)


def main(command: str, folder: Path) -> None:
    if command == "check":
        created = prepare(folder)
        hands = check(folder)
        if not hands:
            start = "Created" if created else "Nothing to check yet in"
            raise SheetError(f"{start} {folder}\nWhat to do next is in docs/accuracy-check.md.")
        print(f"The sheets are complete: {many(len(hands), 'video')}.")
    else:
        path = folder / "measured.json"
        if not path.exists():
            raise SheetError("Nothing has been measured yet. Run `make accuracy`.")
        measured = json.loads(path.read_text(encoding="utf-8"))
        report = render(compare(check(folder), measured, folder), measured)
        (folder / "report.md").write_text(report, encoding="utf-8")
        print(report)
        print(f"Saved in {folder / 'report.md'}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("check", "report"):
        raise SystemExit(__doc__)
    try:
        main(sys.argv[1], Path(sys.argv[2]).resolve())
    except SheetError as error:
        raise SystemExit(str(error)) from None
