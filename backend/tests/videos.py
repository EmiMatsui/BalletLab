"""Small generated videos, so no real recording is ever needed in the tests."""

import io
from typing import Literal

import av
import numpy as np


def make_video(
    seconds: float = 1, container: Literal["mp4", "webm"] = "mp4", width: int = 64, fps: int = 10
) -> bytes:
    buffer = io.BytesIO()
    with av.open(buffer, "w", format=container) as output:
        stream = output.add_stream("mpeg4" if container == "mp4" else "libvpx", rate=fps)
        codec = stream.codec_context
        codec.width, codec.height, codec.pix_fmt = width, 64, "yuv420p"
        for number in range(round(seconds * fps)):
            picture = np.full((64, width, 3), number % 255, np.uint8)
            output.mux(stream.encode(av.VideoFrame.from_ndarray(picture, format="rgb24")))
        output.mux(stream.encode())
    return buffer.getvalue()
