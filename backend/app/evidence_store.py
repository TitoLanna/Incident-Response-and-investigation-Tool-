"""Write-once, content-addressed storage for evidence files.

Files live at <evidence_dir>/<sha[0:2]>/<sha[2:4]>/<sha256>. The hash is computed by the
server while streaming the upload, so it can't be forged by the client. A file that is
already stored is never overwritten, and nothing here deletes files.
"""

from __future__ import annotations

import hashlib
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from fastapi import HTTPException

from .config import settings

CHUNK = 1024 * 1024


@dataclass
class Stored:
    sha256: str
    size_bytes: int


def root() -> Path:
    return Path(settings.evidence_dir)


def path_for(sha256: str) -> Path:
    return root() / sha256[:2] / sha256[2:4] / sha256


def save(stream: BinaryIO) -> Stored:
    limit = settings.max_upload_mb * 1024 * 1024
    tmp_dir = root() / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    size = 0
    fd, tmp_name = tempfile.mkstemp(dir=tmp_dir)
    try:
        with os.fdopen(fd, "wb") as out:
            while chunk := stream.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(status_code=413, detail=f"File is larger than {settings.max_upload_mb} MB")
                digest.update(chunk)
                out.write(chunk)
        if size == 0:
            raise HTTPException(status_code=422, detail="File is empty")
        sha = digest.hexdigest()
        final = path_for(sha)
        if final.exists():
            os.unlink(tmp_name)  # identical content already stored; keep the original untouched
        else:
            final.parent.mkdir(parents=True, exist_ok=True)
            os.replace(tmp_name, final)
            os.chmod(final, 0o444)
        return Stored(sha256=sha, size_bytes=size)
    except BaseException:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def rehash(sha256: str) -> str | None:
    path = path_for(sha256)
    if not path.exists():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(CHUNK):
            digest.update(chunk)
    return digest.hexdigest()
