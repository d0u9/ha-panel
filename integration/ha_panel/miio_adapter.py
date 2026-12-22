"""Xiaomi miio device declarations."""

DOMAIN = "xiaomi_miio"
FIELDS = {"mac", "host"}
NO_SECRET = "No token in the credentials file."


def valid(device):
    return set(device) == FIELDS and isinstance(device["host"], str) and bool(device["host"])


def requires_secret(_device, _keyed):
    return True


def export_device(device, _keyed):
    return device
