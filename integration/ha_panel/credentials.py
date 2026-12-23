"""Read administrator-supplied secrets (device keys, account passwords); they never enter the panel store or its export."""

from hashlib import scrypt
from hmac import compare_digest
import json
from os import urandom
from pathlib import Path

from .store import InvalidData
from .wanted import valid_mac


def read_credentials(path):
    """Return {owner: {name: secret}}: an integration's device secrets, or "accounts" passwords; no configured or existing file means no credentials.

    A device's secret is named by its MAC, written in either case and returned in lower case.
    """
    if not path:
        return {}
    try:
        document = json.loads(Path(path).read_bytes())
    except FileNotFoundError:
        return {}
    except OSError as error:
        raise InvalidData(f"Credentials file cannot be read: {type(error).__name__}.") from error
    except ValueError as error:
        # The message never quotes the file: it holds secrets.
        raise InvalidData("Credentials file is not JSON.") from error
    valid = isinstance(document, dict) and all(
        isinstance(devices, dict) and all(isinstance(secret, str) for secret in devices.values())
        for devices in document.values()
    )
    if not valid:
        raise InvalidData("Credentials file must map each integration to device secrets.")
    return {owner: {name.lower() if valid_mac(name.lower()) else name: secret for name, secret in secrets.items()}
            for owner, secrets in document.items()}


def read_secret(path, name):
    """Return one secret by its name, such as accounts/alice, or None."""
    group, _, key = name.partition("/")
    return read_credentials(path).get(group, {}).get(key)


def hash_secret(secret, salt=None):
    """Return a salted hash that only answers whether another secret is the same one."""
    salt = salt or urandom(16)
    return f"{salt.hex()}${scrypt(secret.encode(), salt=salt, n=2**14, r=8, p=1).hex()}"


def same_secret(secret, recorded):
    """Whether the recorded hash is this secret's; without either they differ."""
    return bool(secret and recorded) and compare_digest(hash_secret(secret, bytes.fromhex(recorded.partition("$")[0])), recorded)
