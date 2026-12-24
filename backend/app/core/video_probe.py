"""Runs in its own process: python -m app.core.video_probe FILE FORMAT"""

import json
import resource
import sys

CPU_SECONDS = 15
MEMORY_BYTES = 1024**3
# Tells the caller that the file is bad, as opposed to this check breaking.
EXIT_BAD_FILE = 3


def probe(path: str, container_format: str) -> None:
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS))
    if sys.platform == "linux":  # macOS does not support this limit
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))

    import av

    options = {"protocol_whitelist": "file"}
    with av.open(path, format=container_format, options=options) as container:
        stream = container.streams.video[0]
        frame = next(container.decode(stream))  # at least one picture must be real
        # Measure from the content: the header's duration can be missing or false.
        container.seek(0)
        first: float | None = None
        last = 0.0
        for packet in container.demux(stream):
            if packet.pts is None:
                continue
            start = float(packet.pts * packet.time_base)
            end = start + float((packet.duration or 0) * packet.time_base)
            first = start if first is None else min(first, start)
            last = max(last, end)
        duration_ms = round((last - (first or 0.0)) * 1000)
        print(
            json.dumps({"duration_ms": duration_ms, "width": frame.width, "height": frame.height})
        )


if __name__ == "__main__":
    import av

    try:
        probe(sys.argv[1], sys.argv[2])
    except (av.FFmpegError, StopIteration, IndexError) as exc:
        print(repr(exc), file=sys.stderr)
        sys.exit(EXIT_BAD_FILE)
