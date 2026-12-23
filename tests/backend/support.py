"""Helpers the backend tests share."""

from types import ModuleType


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result
