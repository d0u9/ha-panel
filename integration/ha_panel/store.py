"""Own panel files and atomic, conditional writes."""

from hashlib import sha256
import json
import mimetypes
import os
from pathlib import Path
import re
import tempfile
from threading import Lock


class Conflict(Exception):
    """The file has changed since the caller read it."""


class InvalidLayout(ValueError):
    """The layout does not meet the panel contract."""


def revision(content):
    return '"' + sha256(content).hexdigest() + '"'


def valid_string(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def valid_size(value):
    return type(value) in (int, float) and value >= 1 and value % 1 == 0


def validate_layout(content):
    try:
        document = json.loads(content, parse_constant=lambda value: float("nan"))
        image = document["floorplan"]
        if not valid_string(image["file"], r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"):
            raise InvalidLayout("Invalid image filename.")
        if any(not valid_size(image[key]) for key in ("width", "height")):
            raise InvalidLayout("Invalid image dimensions.")
        items = document["items"]
        if not isinstance(items, list):
            raise InvalidLayout("Invalid markers.")
        ids, refs = set(), set()
        for item in items:
            validate_marker(item, ids, refs)
        json.dumps(document, allow_nan=False)
    except (KeyError, TypeError, ValueError) as error:
        raise InvalidLayout("Invalid layout.") from error
    return image["file"]


def validate_marker(item, ids, refs):
    marker = item["id"]
    if not valid_string(marker, r"[a-z0-9-]+") or marker in ids:
        raise InvalidLayout("Invalid or duplicate marker ID.")
    ids.add(marker)
    name = item["name"]
    if name is not None and (not isinstance(name, str) or not name.strip()):
        raise InvalidLayout("Invalid marker name.")
    if any(type(item[key]) not in (int, float) or not 0 <= item[key] <= 1 for key in ("x", "y")):
        raise InvalidLayout("Invalid marker coordinates.")
    members = item["refs"]
    if not isinstance(members, list) or not members:
        raise InvalidLayout("Missing marker references.")
    for member in members:
        if not valid_string(member, r"[a-z0-9_]+\.[a-z0-9_]+") or len(member) > 255 or member in refs:
            raise InvalidLayout("Invalid or duplicate entity reference.")
        refs.add(member)


class PanelStore:
    def __init__(self, root):
        self.root = Path(root).absolute()
        self.lock = Lock()

    def path(self, section, filename):
        if section != "environment" or not valid_string(filename, r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"):
            raise FileNotFoundError(filename)
        path = self.root / section / filename
        if path.resolve() != path or not path.is_file():
            raise FileNotFoundError(filename)
        return path

    def read(self, section, filename):
        path = self.path(section, filename)
        mime = mimetypes.guess_type(path.name)[0]
        if filename != "layout.json" and not (mime and mime.startswith("image/")):
            raise FileNotFoundError(filename)
        content = path.read_bytes()
        return content, revision(content), mime

    def save(self, section, filename, content, expected):
        if filename != "layout.json" or section != "environment":
            raise FileNotFoundError(filename)
        with self.lock:
            path = self.path(section, filename)
            if revision(path.read_bytes()) != expected:
                raise Conflict()
            image = validate_layout(content)
            _, _, mime = self.read(section, image)
            if not mime or not mime.startswith("image/"):
                raise InvalidLayout("Floor plan must reference an image.")
            self.atomic_write(path, content)
            return revision(content)

    @staticmethod
    def atomic_write(path, content):
        fd, temporary = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(content)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
