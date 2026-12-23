"""Xiaomi miio device declarations."""

DOMAIN = "xiaomi_miio"
FIELDS = {"mac", "host"}


def valid(device):
    return set(device) == FIELDS and isinstance(device["host"], str) and bool(device["host"])


def requires_secret(_device):
    return True
