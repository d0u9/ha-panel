"""What the backend offers the panel's frontend, in the panel's own terms."""

from typing import Any, Callable, Mapping, NamedTuple


class Caller(NamedTuple):
    user_id: str
    admin: bool


class Request(NamedTuple):
    caller: Caller
    params: Mapping[str, str]
    query: Mapping[str, str]
    headers: Mapping[str, str]
    # The body, or for a multipart route its parts as (file name or None, content).
    content: bytes = b""
    parts: tuple = ()


class Reply(NamedTuple):
    status: int = 200
    content: bytes = b""
    mime: str = "text/plain"
    headers: Mapping[str, str] = {}


class Route(NamedTuple):
    """One HTTP path and method; async handle(Request) returns a Reply. Every caller is signed in."""

    method: str
    path: str
    handle: Callable
    admin: bool = True
    multipart: bool = False


class Message(NamedTuple):
    """One question over the open connection; async handle(Caller, **fields) returns the answer or raises Refused."""

    name: str
    handle: Callable
    fields: Mapping[str, Any] = {}
    admin: bool = True


class Stream(NamedTuple):
    """One subscription over the open connection; open(send) returns its cancel."""

    name: str
    open: Callable
    admin: bool = True


class Page(NamedTuple):
    """A page in the home's own navigation; without a title it is reachable but not listed."""

    path: str
    settings: dict
    title: str | None = None
    admin: bool = True


class Refused(Exception):
    """A question that cannot be answered; the code tells the frontend which kind of failure."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
