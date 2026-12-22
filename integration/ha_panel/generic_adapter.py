"""Device declarations of an integration with no adapter of its own: the device is only confirmed."""


def valid(device):
    return set(device) == {"mac"}


def requires_secret(_device, _keyed):
    return False


def export_device(device, _keyed):
    return device
