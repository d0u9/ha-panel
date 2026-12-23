"""Read administrator-supplied secrets (device keys, account passwords); they never enter the panel store or its export."""

import json
from pathlib import Path


def read_credentials(path):
    """Return {owner: {name: secret}}: an integration's device secrets, or "accounts" passwords; no configured or existing file means no credentials."""
    if not path:
        return {}
    try:
        document = json.loads(Path(path).read_bytes())
    except FileNotFoundError:
        return {}
    except OSError as error:
        raise ValueError(f"Credentials file cannot be read: {type(error).__name__}.") from error
    except ValueError as error:
        # The message never quotes the file: it holds secrets.
        raise ValueError("Credentials file is not JSON.") from error
    valid = isinstance(document, dict) and all(
        isinstance(devices, dict) and all(isinstance(secret, str) for secret in devices.values())
        for devices in document.values()
    )
    if not valid:
        raise ValueError("Credentials file must map each integration to device secrets.")
    return document
