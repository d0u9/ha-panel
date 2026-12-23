"""Device declarations of an integration with no adapter of its own: the device is confirmed, with its key when it is encrypted."""


def valid(device):
    return {"mac"} <= set(device) <= {"mac", "encrypted"} and isinstance(device.get("encrypted", False), bool)


def requires_secret(device):
    return device.get("encrypted", False)
