"""Private video files on local disk.

Names are generated here and never come from the user, so a crafted filename
cannot reach another folder.
"""

import re
import time
import uuid
from pathlib import Path
from typing import Annotated

from fastapi import Depends, Request

from app.core.errors import ApiError

_KEY = re.compile(r"[0-9a-f]{32}")
_STALE_PART_S = 3600


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self._root = root
        root.mkdir(parents=True, exist_ok=True)
        # Unfinished uploads left behind by a crash.
        for part in root.glob("*.part"):
            if time.time() - part.stat().st_mtime > _STALE_PART_S:
                part.unlink(missing_ok=True)

    @staticmethod
    def new_key() -> str:
        return uuid.uuid4().hex

    def path(self, key: str) -> Path:
        if not _KEY.fullmatch(key):
            raise ValueError("invalid storage key")
        return self._root / key

    def new_part(self) -> Path:
        """A temporary place to write to. It is not visible as a video until published."""
        return self._root / f"{uuid.uuid4().hex}.part"

    def publish(self, part: Path, key: str) -> None:
        part.replace(self.path(key))  # one step: never a half-written video

    def delete(self, key: str) -> None:
        self.path(key).unlink(missing_ok=True)


def get_storage(request: Request) -> LocalStorage:
    storage: LocalStorage | None = request.app.state.storage
    if storage is None:
        raise ApiError(503, "STORAGE_NOT_CONFIGURED", "This server does not keep videos.")
    return storage


StorageDep = Annotated[LocalStorage, Depends(get_storage)]
